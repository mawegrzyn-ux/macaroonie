// The venue sweep (docs/VENUE_ACCESS.md 8), beside the cross-tenant one.
// A group is filled through the API (support/fixtures.mjs): nearly everything
// is at its first venue. Then someone with Manage on every module, limited to
// the second venue:
//   1. asks every open route, with the first venue's ids, their own and none:
//      no answer may hold an id or a piece of text that is only in rows
//      hidden from them, and none of those rows may change;
//   2. sends every write the owner made again, as it was and with the first
//      venue swapped for theirs: the same, and nothing every venue shares may
//      change but what SHARED_CHANGES names;
// and no row they can see may point at a hidden one. A route with no answer
// (api/src/venueAccess), or a table with no class (config/venueTables.js),
// fails here.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant, KINDS } from './support/fixtures.mjs'
import { withTenant } from '../src/config/db.js'
import { runAs, SYSTEM_REFUSED } from '../src/config/venueLimit.js'
import { VENUE_TABLES } from '../src/config/venueTables.js'
import { allAnswers } from '../src/venueAccess/index.js'
import { MODULES, levelsOf } from '../src/config/modules.js'

// Signed-in routes start with these, but for the ones a link or a token opens.
const SIGNED_IN = [/^\/api\//, /^\/mcp\/staff\//]
const PUBLIC = [
  /^\/api\/site\//, /^\/api\/menus\/public\//, /^\/api\/menus\/:id\/print$/, /^\/api\/reports\/print\//,
  /^\/api\/report-data\//, /^\/api\/health$/, /^\/api\/platform-interest$/, /^\/api\/square\/oauth\/callback$/,
]
// Tables every venue shares that a day's work at one venue may change, with why.
const SHARED_CHANGES = {
  customers: 'a guest\'s record is made or put right with a booking',
}
// Kept about a person or a call, not about a venue.
const RECORDS = new Set(['usage_events', 'ai_usage', 'ai_usage_people', 'ai_requests', 'users', 'report_stars', 'reports',
  'report_schedules', 'user_notify', 'push_devices', 'reminders', 'ai_access_tokens', 'ai_oauth_grants', 'user_office_pins', 'home_suggestion_hides',
  'feature_requests', 'feature_request_upvotes', 'issue_log'])
const DATE = /^(date|week|week_start|weekStart|day)$/
const OTHER = { dow: ['1'], type: ['bounces'], email: ['nobody@zqx.test'], gateway: ['demo'], key: ['x'], token: ['x'], n: ['0'] }
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
const LIMITED = 'a-limited'
const CONCURRENCY = 8
const MAX_COMBOS = 60

let ctx

const strings = (v, out) => {
  if (typeof v === 'string') out.add(v)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out)
  return out
}

/** Every row of the group by table, as someone with `limit` reads it. */
const rowsFor = (tables, tenantId, limit) => runAs(limit, () => withTenant(tenantId, async tx => {
  const out = {}
  for (const t of tables) out[t] = (await tx.unsafe(`SELECT to_jsonb(x) AS r FROM "${t}" x WHERE tenant_id = $1`, [tenantId])).map(x => x.r)
  return out
}))

const print = rows => rows.map(r => JSON.stringify(r)).sort()

before(async () => {
  const ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  const tables = [...(await sql`
    SELECT DISTINCT c.table_name AS n FROM information_schema.columns c
      JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' ORDER BY 1`).map(r => r.n)]
  const permissions = Object.fromEntries(MODULES.map(m => [m.key, levelsOf(m.key).includes('manage') ? 'manage' : levelsOf(m.key).at(-1)]))
  const role = await ok(as(A.owner, ids.a).post('/api/access/roles', { key: 'everything', label: 'Everything', permissions }), 'role')
  const [u] = await sql`
    INSERT INTO users (tenant_id, email, role, custom_role_id, auth0_user_id, venues_limited)
    VALUES (${ids.a}, 'limited@test.local', 'operator', ${role.id}, ${LIMITED}, true) RETURNING id`
  await sql`INSERT INTO user_venues (tenant_id, user_id, venue_id) VALUES (${ids.a}, ${u.id}, ${filled.ids.venue2})`
  filled.venueName = (await sql`SELECT name FROM venues WHERE id = ${filled.ids.venue}`)[0].name
  ctx = { t: ids.a, filled, tables, V1: filled.ids.venue, V2: filled.ids.venue2, me: as(LIMITED, ids.a), app: await getApp(), role }
})

test('every signed-in route has an answer, and every answer a route', () => {
  const routes = new Set(ctx.app.routeList.filter(r => r.method !== 'HEAD' && r.method !== 'OPTIONS'
    && SIGNED_IN.some(p => p.test(r.url)) && !PUBLIC.some(p => p.test(r.url))).map(r => r.method + ' ' + r.url))
  const answers = allAnswers()
  assert.deepEqual([...routes].filter(r => !answers.has(r)), [], 'routes with no answer: add them to api/src/venueAccess/<area>.js')
  assert.deepEqual([...answers.keys()].filter(r => !routes.has(r)), [], 'answers for routes that are not there')
})

test('every tenant table has a class, and the database holds it', async () => {
  assert.deepEqual(ctx.tables.filter(t => !VENUE_TABLES[t]), [], 'tables with no class: add them to api/src/config/venueTables.js and call venue_policy() in the migration')
  assert.deepEqual(Object.keys(VENUE_TABLES).filter(t => !ctx.tables.includes(t)), [])
  const held = new Set((await sql`SELECT tablename FROM pg_policies WHERE policyname = 'venue_limit' AND permissive = 'RESTRICTIVE'`).map(r => r.tablename))
  assert.deepEqual(ctx.tables.filter(t => (VENUE_TABLES[t] !== 'group') !== held.has(t)), [], 'class and policy disagree')
  // A table that names a venue is never called the group's without a reason here.
  const named = await sql`SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'venue_id'`
  assert.deepEqual(named.map(r => r.t).filter(t => VENUE_TABLES[t] === 'group' && t !== 'user_venues'), [])
})

async function hiddenFrom(limit) {
  const all = await rowsFor(ctx.tables, ctx.t, null)
  const seen = await rowsFor(ctx.tables, ctx.t, limit)
  const hidden = {}
  const seenText = new Set(), seenIds = new Set([ctx.t])
  for (const t of ctx.tables) {
    const mine = new Set(print(seen[t]))
    hidden[t] = all[t].filter(r => !mine.has(JSON.stringify(r)))
    for (const r of seen[t]) { strings(r, seenText); if (r.id) seenIds.add(String(r.id)) }
  }
  const everySeen = [...seenText].join('\n')
  // Not another venue's: what the platform's own lists and the group's supplier
  // packs say, which a hidden row happens to repeat.
  const known = new Set(['Subtotal', 'Period', 'Handed to the driver', 'Bookings by source',
    ' KITCHEN USE ONLY ', 'ALLERGENS NOT ALL KNOWN. Ask before you use it for a guest with an allergy.', 'THAWED', 'Never top it up'])
  // A label's dates are nobody's: two printed in the same minute say the same.
  const everyones = s => known.has(s) || /^((Bag|Tin) · |(Made|Delivered|Taken out|Opened|Cut|Portioned|Put out|READY|USE BY|Never after) \w{3} \d)/.test(s) || s.startsWith('Where bookings came from')
  const ids = new Map(), words = new Map()
  for (const [t, rows] of Object.entries(hidden)) for (const r of rows) {
    if (r.id && !seenIds.has(String(r.id))) ids.set(String(r.id), t)
    for (const s of strings(r, new Set())) {
      // Words that say something: not a number, a day, an id, a colour or a fixed value in lower case.
      if (s.length >= 6 && s.length < 200 && /[A-Z ]/.test(s) && !/^[\d\s:.,TZ+-]+$/.test(s) && !everySeen.includes(s) && !everyones(s)) words.set(s, t)
    }
  }
  return { hidden, seen, ids, words }
}

const flat = h => Object.fromEntries(Object.entries(h).map(([t, rows]) => [t, print(rows).join('\n')]))
const changed = (a, b) => Object.keys(b).filter(t => a[t] !== b[t])

/** What an answer holds that only hidden rows do (and that wasn't sent). */
function leaksIn(body, sent, { ids, words }) {
  // A transfer, and what a central kitchen was asked for, names both its ends: the one thing they may know of another venue.
  if (/\/api\/(stock\/(transfers\/|venues\/[^/]+\/(transfers|today|kitchen))|purchasing\/(kitchen-asks\/|venues\/[^/]+\/kitchens))/.test(sent)) {
    ids = new Map([...ids].filter(([, t]) => t !== 'venues'))
    words = new Map([...words].filter(([w, t]) => t !== 'venues' || w !== ctx.filled.venueName))
  }
  const found = [...new Set(body.match(UUID) || [])].filter(id => ids.has(id) && !sent.includes(id)).map(id => 'id of ' + ids.get(id))
  for (const [w, t] of words) if (body.includes(JSON.stringify(w).slice(1, -1)) && !sent.includes(w)) found.push('"' + w + '" of ' + t)
  return [...new Set(found)].slice(0, 4)
}

async function sweep(calls, known) {
  const leaks = [], crashes = [], statuses = {}
  const one = async c => {
    const res = await ctx.me.request(c.method, c.url, c.body)
    statuses[res.status] = (statuses[res.status] || 0) + 1
    if (res.status === 500 || res.body?.includes(SYSTEM_REFUSED)) crashes.push(c.key + ' -> ' + c.url + ' ' + res.body.slice(0, 120))
    const found = leaksIn(res.body || '', c.url + JSON.stringify(c.body ?? null), known)
    if (found.length) leaks.push(c.key + ' -> ' + c.url.replaceAll(ctx.V1, 'V1').replaceAll(ctx.V2, 'V2') + ' ' + res.status + ': ' + found.join('; '))
    return res
  }
  for (let i = 0; i < calls.length; i += CONCURRENCY) await Promise.all(calls.slice(i, i + CONCURRENCY).map(one))
  return { leaks, crashes, statuses }
}

test('no open route gives a limited person another venue\'s data', { timeout: 20 * 60_000 }, async t => {
  assert.deepEqual(ctx.filled.failed, [], 'fixtures that failed')
  const known = await hiddenFrom([ctx.V2])
  t.diagnostic('hidden: ' + known.ids.size + ' ids, ' + known.words.size + ' texts')
  assert.ok(known.ids.size > 300 && known.words.size > 100)
  const before = flat(known.hidden)
  const pool = {}
  for (const tb of ctx.tables) {
    const h = known.hidden[tb].find(r => r.id), s = known.seen[tb].find(r => r.id)
    pool[tb] = [h?.id, s?.id].filter(Boolean)
  }
  const calls = []
  for (const [key, answer] of allAnswers()) {
    if (answer.is !== 'open') continue
    const [method, url] = key.split(' ')
    if (method === 'DELETE' && url.startsWith('/api/shared-devices')) continue
    const names = [...url.matchAll(/:([A-Za-z_]+)/g)].map(m => m[1])
    const parts = url.split('/')
    const values = names.map(n => {
      if (DATE.test(n)) return ['2026-10-19']
      if (OTHER[n]) return OTHER[n]
      if (n === 'tenantSlug') return ['thai-house']
      if (n === 'venueId' || (n === 'id' && parts[2] === 'venues')) return [ctx.V1, ctx.V2]
      const from = KINDS[n] || tablesFor(url, n)
      return from.flatMap(k => pool[k] || [])
    })
    let combos = values.reduce((acc, l) => acc.flatMap(a => (l.length ? l : ['00000000-0000-0000-0000-000000000000']).map(v => [...a, v])), [[]])
    if (combos.length > MAX_COMBOS) combos = combos.filter((_, i) => i % Math.ceil(combos.length / MAX_COMBOS) === 0)
    for (const c of combos) {
      let u = url
      names.forEach((n, i) => { u = u.replace(':' + n, encodeURIComponent(c[i])) })
      if (method !== 'GET') { calls.push({ key, method, url: u, body: method === 'DELETE' ? undefined : {} }); continue }
      const days = 'date=2026-10-19&from=2025-01-01&to=2027-12-31&week=2026-10-19&week_start=2026-10-19'
      for (const q of names.length ? ['', '?' + days] : ['', '?' + days, '?venue_id=' + ctx.V2, '?venue_id=' + ctx.V2 + '&' + days, '?venue_id=' + ctx.V1, '?venue_ids=' + ctx.V1 + ',' + ctx.V2]) {
        calls.push({ key, method, url: u + q })
      }
    }
  }
  const r = await sweep(calls, known)
  t.diagnostic('calls: ' + calls.length + ', statuses: ' + JSON.stringify(r.statuses))
  assert.deepEqual(r.leaks, [], 'another venue\'s data in an answer')
  assert.deepEqual(r.crashes, [], 'routes that crashed')
  assert.deepEqual(changed(before, flat((await hiddenFrom([ctx.V2])).hidden)), [], 'hidden rows changed')
})

// :id on a route says nothing of its table: every table whose name shares a word with the address.
function tablesFor(url) {
  const words = url.split('/').filter(w => w && !w.startsWith(':') && w !== 'api').map(w => w.replace(/-/g, '_').replace(/s$/, ''))
  const hit = ctx.tables.filter(t => words.some(w => w.length > 2 && t.includes(w)))
  return hit.length ? hit : ctx.tables
}

test('the owner\'s writes sent again by a limited person reach neither another venue nor what every venue shares', { timeout: 20 * 60_000 }, async t => {
  const leaks = [], crashes = [], hiddenChanges = [], sharedChanges = [], statuses = {}
  const answers = allAnswers()
  const shared = async () => {
    const now = await hiddenFrom([ctx.V2])
    return { known: now, hidden: flat(now.hidden), group: flat(Object.fromEntries(ctx.tables.filter(x => (['group', 'shared'].includes(VENUE_TABLES[x]) && !RECORDS.has(x)) || VENUE_TABLES[x] === 'every').map(x => [x, x in now.seen && VENUE_TABLES[x] === 'every' ? now.seen[x].filter(r => r.venue_id === null) : now.seen[x]]))) }
  }
  const sends = []
  for (const w of ctx.filled.writes) {
    sends.push(w)
    const swap = s => s.replaceAll(ctx.V1, ctx.V2)
    const own = { ...w, url: swap(w.url), body: w.body === undefined ? undefined : JSON.parse(swap(JSON.stringify(w.body))) }
    if (own.url !== w.url || JSON.stringify(own.body) !== JSON.stringify(w.body)) sends.push(own)
  }
  let state = await shared()
  // In groups, then one by one only where a group changed something.
  const send = async w => {
    const res = await ctx.me.request(w.method, w.url, w.body)
    statuses[res.status] = (statuses[res.status] || 0) + 1
    const key = w.method + ' ' + w.url.replaceAll(ctx.V1, 'V1').replaceAll(ctx.V2, 'V2')
    if (res.status === 500 || res.body?.includes(SYSTEM_REFUSED)) crashes.push(key + ' ' + res.body.slice(0, 160))
    heard.push({ key: key + ' ' + res.status, body: res.body || '', sent: w.url + JSON.stringify(w.body ?? null) })
    return key + ' ' + res.status
  }
  let heard = []
  for (let i = 0; i < sends.length; i += 12) {
    const said = []
    heard = []
    for (const w of sends.slice(i, i + 12)) said.push(await send(w))
    const now = await shared()
    // Judged on what is hidden after them: what they made themselves isn't.
    for (const x of heard) {
      const found = leaksIn(x.body, x.sent, now.known)
      if (found.length) leaks.push(x.key + ': ' + found.join('; '))
    }
    const h = changed(state.hidden, now.hidden), g = changed(state.group, now.group).filter(x => !SHARED_CHANGES[x])
    const done = said.filter(s => / 2\d\d$/.test(s)).join(' | ')
    if (h.length) hiddenChanges.push(h.join(', ') + ' by one of: ' + done)
    if (g.length) sharedChanges.push(g.join(', ') + ' by one of: ' + done)
    state = now
  }
  t.diagnostic('sent ' + sends.length + ', statuses: ' + JSON.stringify(statuses) + ', answers: ' + answers.size)
  assert.deepEqual(hiddenChanges, [], 'another venue\'s rows changed')
  assert.deepEqual(sharedChanges, [], 'rows every venue shares changed')
  assert.deepEqual(leaks, [], 'another venue\'s data in an answer')
  assert.deepEqual(crashes, [], 'writes that crashed')
})

test('what every venue shares can\'t be written by someone limited, whatever the route', async () => {
  const quiet = []
  for (const t of ctx.tables.filter(x => VENUE_TABLES[x] === 'shared')) {
    const col = (await sql`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${t} AND column_name <> 'tenant_id' AND is_generated = 'NEVER' LIMIT 1`)[0].c
    const n = await runAs([ctx.V1], () => withTenant(ctx.t, async tx => (await tx.unsafe(`UPDATE "${t}" SET "${col}" = "${col}" WHERE tenant_id = '${ctx.t}'`)).count)).catch(e => (e.code === '42501' ? 'refused' : e.message))
    if (n !== 'refused' && n !== 0) quiet.push(t + ' ' + n)
    const gone = await runAs([ctx.V1], () => withTenant(ctx.t, async tx => (await tx.unsafe(`DELETE FROM "${t}" WHERE tenant_id = '${ctx.t}'`)).count))
    if (gone) quiet.push(t + ' deleted ' + gone)
  }
  assert.deepEqual(quiet, [])
})

test('no row a limited person made points at another venue\'s', async () => {
  const now = await hiddenFrom([ctx.V2])
  const found = []
  for (const t of ctx.tables) {
    if (!['venue', 'unknown'].includes(VENUE_TABLES[t])) continue
    for (const r of now.seen[t]) {
      const { id, ...rest } = r
      const hits = [...new Set(JSON.stringify(rest).match(UUID) || [])].filter(x => now.ids.has(x))
      if (hits.length) found.push(t + ' -> ' + hits.map(x => now.ids.get(x)).join(', '))
    }
  }
  assert.deepEqual([...new Set(found)], [])
})

test('at their own venue a limited person is answered as someone with every venue is', { timeout: 10 * 60_000 }, async () => {
  const people = {}
  for (const [name, limited] of [['first', true], ['all', false]]) {
    const [u] = await sql`INSERT INTO users (tenant_id, email, role, custom_role_id, auth0_user_id, venues_limited)
      VALUES (${ctx.t}, ${name + '@test.local'}, 'operator', ${ctx.role.id}, ${'a-' + name}, ${limited}) RETURNING id`
    if (limited) await sql`INSERT INTO user_venues (tenant_id, user_id, venue_id) VALUES (${ctx.t}, ${u.id}, ${ctx.V1})`
    people[name] = as('a-' + name, ctx.t)
  }
  const { hidden } = await hiddenFrom([ctx.V2])   // what is at the first venue
  const calls = []
  for (const [key, answer] of allAnswers()) {
    if (answer.is !== 'open' || !key.startsWith('GET ')) continue
    let url = key.slice(4)
    for (const [, n] of url.matchAll(/:([A-Za-z_]+)/g)) {
      const id = DATE.test(n) ? '2026-10-19' : OTHER[n] ? OTHER[n][0]
        : n === 'venueId' || url.startsWith('/api/venues/:id') ? ctx.V1
          : (KINDS[n] || tablesFor(url)).flatMap(k => hidden[k] || []).find(r => r.id)?.id ?? '00000000-0000-0000-0000-000000000000'
      url = url.replace(':' + n, encodeURIComponent(id))
    }
    calls.push([key, url], [key, url + '?venue_id=' + ctx.V1], [key, url + '?venue_id=' + ctx.V1 + '&date=2026-10-19'])
  }
  const differ = []
  for (let i = 0; i < calls.length; i += CONCURRENCY) await Promise.all(calls.slice(i, i + CONCURRENCY).map(async ([key, url]) => {
    const [a, b] = await Promise.all([people.first.get(url), people.all.get(url)])
    if (a.status !== b.status) differ.push(key + ' ' + a.status + ' not ' + b.status + ' ' + (a.json?.error || ''))
  }))
  assert.deepEqual([...new Set(differ)], [])
  // A task at their venue can be given to them (and not one at another).
  const [first] = await sql`SELECT id FROM users WHERE auth0_user_id = 'a-first'`
  const owner = as(A.owner, ctx.t)
  const { tasks } = await ok(owner.get('/api/ops/today?venue_id=' + ctx.V1))
  assert.ok(tasks.length, 'the fixtures leave tasks on Home')
  const given = await owner.post('/api/ops/tasks', { venue_id: ctx.V1, key: tasks[0].key, action: 'assign', owner_id: first.id })
  assert.equal(given.status, 200, given.body)
  // And the day's work itself: an open route never refuses them at their own venue,
  // but for what changes the group's.
  const refused = new Set()
  // A board or a playlist of no one venue is the group's: a limited person makes and changes their venue's own.
  const groupsScreens = async w => {
    const [, what, id] = w.url.match(/^\/api\/screens\/(designs|playlists)(?:\/([0-9a-f-]{36}))?$/) || []
    if (!what) return false
    if (!id) return !w.body?.venue_id
    const [row] = await sql`SELECT venue_id FROM ${sql('screen_' + what)} WHERE id = ${id}`
    return !!row && !row.venue_id
  }
  for (const w of ctx.filled.writes) {
    if (JSON.stringify([w.url, w.body ?? null]).includes(ctx.V2)) continue
    const res = await people.first.request(w.method, w.url, w.body)
    if (res.status === 500) refused.add('500 ' + w.method + ' ' + w.url + ' ' + res.body.slice(0, 100))
    if (res.status !== 403 || res.json?.code !== 'venue_limit') continue
    const route = [...allAnswers()].find(([k, a]) => a.is === 'open' && k.startsWith(w.method + ' ')
      && new RegExp('^' + k.split(' ')[1].replace(/:[A-Za-z_]+/g, '[^/]+') + '$').test(w.url.split('?')[0]))
    if (route && await groupsScreens(w)) continue
    if (route) refused.add(route[0] + ': ' + res.json.error)
  }
  assert.deepEqual([...refused], [])
})

after(closeApp)
