// Times the stock and costing pages, reports and jobs on the big group seed.mjs makes,
// and keeps every answer, so an old and a new way of working something out can be
// held against each other to the last penny and gram (inventory.speed-at-scale).
//
//   node --import ./test/support/register.mjs test/support/scale/time.mjs --save <file>
//        [--against <file saved before>] [--only <words in a name>] [--runs 2] [--limited]
//
// --limited: as someone limited to three venues (app.venue_ids set: docs/VENUE_ACCESS.md).
// Prints each case's best time and the size of its answer; with --against, the time it
// took then and the first difference in what it answers. Exit 1 when an answer differs.
// The two runs must be on the same database on the same day.
import fs from 'node:fs'
import { as, ok, sql, closeApp } from '../app.mjs'
import { assertTestDatabase, A } from '../seed.mjs'

const arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1] ?? true }
const RUNS = Number(arg('runs') || 2)
const limited = process.argv.includes('--limited')
await assertTestDatabase()

const [T] = await sql`SELECT tenant_id AS id FROM venues WHERE slug = 'scale-1'`
if (!T) { console.error('Run seed.mjs first'); process.exit(2) }
const venues = await sql`SELECT id FROM venues WHERE tenant_id = ${T.id} AND slug LIKE 'scale-%' ORDER BY name`
const V = venues[1].id
const item = async n => (await sql`SELECT id FROM inv_items WHERE tenant_id = ${T.id} AND name = ${'Item ' + String(n).padStart(4, '0')}`)[0].id
const [I, MERGED] = [await item(24), await item(5)]
const [{ id: SUP }] = await sql`SELECT supplier_id AS id FROM inv_quotes WHERE tenant_id = ${T.id} GROUP BY 1 ORDER BY 1 LIMIT 1`
const [{ id: MENU }] = await sql`SELECT id FROM menus WHERE tenant_id = ${T.id} ORDER BY sort_order LIMIT 1`
const [{ id: RECIPE }] = await sql`SELECT id FROM recipes WHERE tenant_id = ${T.id} AND name = 'Dish 0011'`
const [period] = await sql`SELECT id FROM stock_periods WHERE tenant_id = ${T.id} AND venue_id = ${V} ORDER BY to_at DESC LIMIT 1`
const [old] = await sql`SELECT id FROM stock_periods WHERE tenant_id = ${T.id} AND venue_id = ${V} ORDER BY to_at LIMIT 1`
const [count] = await sql`SELECT id FROM stock_counts WHERE tenant_id = ${T.id} AND venue_id = ${V} AND kind = 'full' ORDER BY counted_at DESC LIMIT 1`
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)

await sql`UPDATE users SET venues_limited = ${limited} WHERE tenant_id = ${T.id} AND auth0_user_id = ${A.operator}`
await sql`INSERT INTO user_venues (tenant_id, user_id, venue_id) SELECT ${T.id}, u.id, v.id FROM users u CROSS JOIN unnest(${venues.slice(0, 3).map(v => v.id)}::uuid[]) v(id) WHERE u.tenant_id = ${T.id} AND u.auth0_user_id = ${A.operator} ON CONFLICT DO NOTHING`
if (limited) await sql`UPDATE tenant_roles SET permissions = permissions || '{"stock":"manage","costing":"manage","recipes":"manage","purchasing":"manage","purchasing_setup":"view","pos_reports":"view","reports":"use"}'::jsonb WHERE tenant_id = ${T.id} AND key = 'operator'`
const me = as(limited ? A.operator : A.owner, T.id)
const get = url => () => ok(me.get(url), url)
const report = spec => () => ok(me.post('/api/reports/preview', { spec, fresh: true }), JSON.stringify(spec).slice(0, 60))
const st = '/api/stock/venues/' + V
// Without a period a report works the whole history out.
const last = n => ({ params: [{ key: 'period', type: 'period', default: { relative: 'last_n_days', n } }], filters: [{ field: 'date', op: 'in_period', param: 'period' }] })

const cases = {
  'on hand': get(st),
  'item history': get(`${st}/items/${I}/moves`),
  'item history, merged': get(`${st}/items/${MERGED}/moves`),
  'variance now': get(st + '/variance?period=current'),
  'variance, last period': get(`${st}/variance?period=${period.id}`),
  'variance, first period': get(`${st}/variance?period=${old.id}`),
  'variance, one item': get(`${st}/variance/items/${I}?period=${period.id}`),
  'variance, key items': get(st + '/variance/key'),
  'variance by venue': get(`/api/stock/variance/by-venue?item=${I}`),
  'count review': get('/api/stock/counts/' + count.id),
  'food cost week': get(st + '/food-cost/week'),
  'overview tile': get('/api/stock/overview'),
  'dishes over target': get(st + '/cost-targets'),
  'usage': get(st + '/usage'),
  'suggested order': get(`${st}/suggested-order?supplier_id=${SUP}`),
  'recipes, group': get('/api/recipes'),
  'recipes at a venue': get('/api/recipes?venue_id=' + V),
  'recipes, average paid': get(`/api/recipes?venue_id=${V}&basis=average`),
  'one recipe': get(`/api/recipes/${RECIPE}?venue_id=${V}`),
  'dishes and links': get('/api/recipe-links/dishes'),
  'menu margins': get(`/api/menu-margins?menu_id=${MENU}&venue_id=${V}`),
  'menu margins, average paid': get(`/api/menu-margins?menu_id=${MENU}&venue_id=${V}&basis=average`),
  'sold margins': get(`/api/menu-margins/sold?venue_id=${V}`),
  'menu engineering': get(`/api/menu-margins/engineering?menu_id=${MENU}`),
  'allergen checks': get('/api/allergen-checks'),
  'report: on hand': report({ subject: 'stock.on_hand', kind: 'summary', rows: ['venue.name'], measures: [{ measure: 'value' }] }),
  'report: moves, a week': report({ subject: 'stock.moves', kind: 'list', rows: ['date', 'item_name', 'kind', 'change', 'balance'], ...last(7) }),
  'report: variance': report({ subject: 'stock.variance', kind: 'list', rows: ['item_name', 'variance', 'unexplained'], ...last(28) }),
  'report: count lines': report({ subject: 'stock.count_lines', kind: 'list', rows: ['item_name', 'difference', 'value'], ...last(7) }),
  'report: recipe costs': report({ subject: 'recipes.costs', kind: 'list', rows: ['recipe', 'cost'] }),
}
// Changing something: timed once and put back, so the next run starts from the same place.
const codes = await sql`SELECT supplier_code AS code, price::float8 AS price FROM inv_quotes WHERE tenant_id = ${T.id} AND supplier_id = ${SUP} AND is_active ORDER BY supplier_code`
const changes = limited ? {} : {
  'price update, one supplier': {
    run: () => ok(me.post('/api/inventory/price-update', { supplier_id: SUP, rows: codes.map(c => ({ code: c.code, price: Math.round(c.price * 130) / 100 })) })),
    back: () => ok(me.post('/api/inventory/price-update', { supplier_id: SUP, rows: codes.map(c => ({ code: c.code, price: c.price })) })),
  },
  'close a period': {
    run: async () => { const r = await ok(me.post(`/api/stock/periods/${period.id}/close`, {})); return { ...r, period: null } },
    back: () => sql`UPDATE stock_periods SET status = 'open', figures = NULL, closed_at = NULL, closed_by = NULL, days_from = NULL, days_to = NULL, history = '[]' WHERE id = ${period.id}`,
  },
}

// What is a moment of the run, not a figure.
const MOMENTS = new Set(['worked_at', 'as_of', 'ran_at', 'took_ms', 'ms', 'run_id', 'computed_at', 'generated_at'])
const plain = v => JSON.parse(JSON.stringify(v, (k, x) => (MOMENTS.has(k) ? undefined : x)))
const differs = (a, b, at = '') => {
  if (Object.is(a, b)) return null
  // Postgres adds a sum of floats in whatever order its workers read it: the sixteenth figure is noise in both.
  if (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-13 * Math.max(Math.abs(a), Math.abs(b))) return null
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) && a.length !== b.length) return `${at}: ${a.length} against ${b.length} rows`
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = differs(a[k], b[k], at + '.' + k); if (d) return d }
    return null
  }
  return `${at}: ${JSON.stringify(a)?.slice(0, 80)} against ${JSON.stringify(b)?.slice(0, 80)}`
}

const against = arg('against') ? JSON.parse(fs.readFileSync(arg('against'), 'utf8')) : null
const saved = {}
let bad = 0
const only = arg('only')   // '=name' for that one alone
const skip = name => only && (only[0] === '=' ? name !== only.slice(1) : !name.includes(only))
await ok(me.get('/api/stock/meta'))
const show = (name, ms, answer) => {
  saved[name] = { ms, answer: plain(answer) }
  if (arg('save')) fs.writeFileSync(arg('save'), JSON.stringify(saved))   // as it goes: a case can run the process out of memory
  const was = against?.[name]
  const d = was ? differs(was.answer, saved[name].answer) : null
  if (d) bad++
  console.log(name.padEnd(30), String(ms).padStart(7) + ' ms', was ? ('was ' + was.ms).padStart(11) : '', was ? (d ? 'DIFFERS ' + d : 'the same') : (JSON.stringify(answer).length / 1024).toFixed(0) + ' KB')
}
for (const [name, run] of Object.entries(cases)) {
  if (skip(name)) continue
  try {
    let best = Infinity, answer
    for (let i = 0; i < RUNS; i++) { const t = performance.now(); answer = await run(); best = Math.min(best, performance.now() - t); if (best > 8000) break }
    show(name, Math.round(best), answer)
  } catch (e) { console.log(name.padEnd(30), 'FAILED ' + e.message.slice(0, 200)); if (against?.[name]) bad++ }
}
for (const [name, { run, back }] of Object.entries(changes)) {
  if (skip(name)) continue
  try { const t = performance.now(); const answer = await run(); show(name, Math.round(performance.now() - t), answer) } catch (e) { console.log(name.padEnd(30), 'FAILED ' + e.message.slice(0, 200)) } finally { await back() }
}
await sql`UPDATE users SET venues_limited = false WHERE tenant_id = ${T.id} AND auth0_user_id = ${A.operator}`
await closeApp()
process.exit(bad ? 1 : 0)
