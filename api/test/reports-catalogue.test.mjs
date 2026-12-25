// The report catalogue against the database (docs/REPORTS.md 5.3, 5.6 and
// section 19, "Catalogue"):
//
//   every table has one decision: a subject reads it, it is planned, it is
//     settings, or it is left out with a reason
//   every id column of a table a subject reads is linked, offered or left
//     out on purpose (a new link can't be missed); other new columns are
//     listed as "not offered yet" without failing
//   nothing that must stay secret is read, and nothing of the SQL leaves
//     the server
//   every field, grouping, figure and link of every subject runs
//   every subject and starter file of the two folders is gathered
//
// How many subjects, tables and decisions there are isn't pinned here: `node
// api/scripts/report-catalogue.js` prints the counts.
import { test, before, after } from 'node:test'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { as, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { sellTwoDays } from './support/tillDays.mjs'
import { runner } from './support/reports.mjs'
import { CATALOGUE, CATALOGUE_MODULES, AREAS, catalogueView, canSee } from '../src/reports/catalogue/index.js'
import { PLANNED, SETTINGS, LEFT_OUT, checkDecisions, tableDecisions, catalogueTables } from '../src/reports/catalogue/decisions.js'
import { tableCoverage, secretsRead, columnUse } from '../src/reports/catalogue/coverage.js'
import { MODULE_KEYS } from '../src/config/modules.js'
import { bucketsFor } from '../../shared/reports/paths.js'
import { EVENT_LABELS, TILL_EVENT_TYPES } from '../src/reports/catalogue/till.js'
import { gather } from '../src/reports/catalogue/gather.js'
import { FILES as CATALOGUE_FILES } from '../src/reports/catalogue/files.js'
import { FILES as STARTER_FILES } from '../src/reports/starters/files.js'
import { STARTERS } from '../src/reports/starters/index.js'

let ids, columns, tables

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures: ' + JSON.stringify(filled.failed).slice(0, 600))
  await sellTwoDays({ owner: as(A.owner, ids.a), tenantId: ids.a, filled })
  columns = await sql`
    SELECT c.table_name AS "table", c.column_name AS "column", c.data_type AS type
      FROM information_schema.columns c
      JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
     ORDER BY c.table_name, c.ordinal_position`
  tables = [...new Set(columns.map(c => c.table))]
})
after(closeApp)

test('every table in the database has one decision, and every decision names a table', () => {
  const d = checkDecisions(CATALOGUE, tables)
  assert.deepEqual(d.missing, [], 'tables with no decision: add a subject that reads them, or the table to the `decisions` of its area\'s file in src/reports/catalogue/')
  assert.deepEqual(d.twice, [], 'tables decided more than once (in one catalogue file or in two)')
  assert.deepEqual(d.gone, [], 'a catalogue file\'s `decisions` names tables that are gone')
  assert.equal(d.counts.subject + d.counts.planned + d.counts.settings + d.counts.out, tables.length)
  // How many of each there are is printed by `node api/scripts/report-catalogue.js`:
  // a new table or subject changes the counts, and that is no mistake.

  // Left-out tables carry a reason; planned ones an area with a phase.
  for (const [reason, list] of Object.entries(LEFT_OUT)) {
    assert.ok(reason.trim().length > 8, 'a reason: ' + reason)
    assert.ok(list.length, reason + ' leaves nothing out')
  }
  for (const [area, a] of Object.entries(PLANNED)) {
    assert.ok(Array.isArray(a.happen) && Array.isArray(a.group), area)
    assert.ok(a.happen.length + a.group.length > 0, area + ' plans nothing')
    assert.ok([3, 4, 5, undefined].includes(a.phase), area + ' phase')
  }
  assert.equal(new Set(SETTINGS).size, SETTINGS.length)

  // The tables report subjects read are the ones the catalogue says it reads.
  const read = catalogueTables(CATALOGUE)
  assert.deepEqual(read.get('pos_check_lines'), ['till.lines', 'till.voids', 'sales.dishes', 'stock.on_hand', 'stock.moves', 'stock.count_lines', 'stock.adjustments', 'stock.waste', 'stock.variance', 'stock.food_cost', 'recipes.coverage'])
  assert.deepEqual(read.get('cash_staff'), ['till.takers', 'rota.staff_weeks', 'rota.weeks', 'rota.pot_weeks', 'rota.tip_shares', 'staff.people'])
  assert.deepEqual(read.get('gloriafood_orders'), ['online.sales', 'recipes.coverage'])
  assert.deepEqual(read.get('kds_log'), ['kitchen.tickets', 'kitchen.remakes'])
  assert.deepEqual(read.get('reviews'), ['website.reviews'])
  assert.deepEqual(read.get('local_info_items'), ['local.weather', 'local.weather_hours', 'local.items'])
  assert.deepEqual(read.get('ai_usage'), ['pepper.usage'])
  assert.deepEqual(read.get('users'), ['group.team'])
  // The rota's own rows, and the weeks and days worked out from them.
  assert.deepEqual(read.get('rota_entries'), ['rota.staff_weeks', 'rota.weeks', 'rota.days', 'rota.pot_weeks', 'rota.tip_shares', 'rota.entries'])
  // A table read by rows worked out for each run counts as read by them.
  assert.deepEqual(read.get('cash_wage_entries'), ['cash.days', 'cash.weeks', 'cash.wages', 'rota.staff_weeks', 'rota.weeks', 'rota.pot_weeks', 'rota.tip_shares'])
  assert.deepEqual(read.get('fs_temp_logs'), ['safety.fridge_checks', 'safety.days'])
  // A restaurant order's lines, read by Suggested orders since inventory phase 9a (migration 320): what was suggested beside what was ordered.
  assert.deepEqual(read.get('supply_order_lines'), ['stock.suggestions'])
  // Past runs' own record: read by Report runs; the files kept are counted on their run.
  assert.deepEqual(read.get('report_runs'), ['group.report_runs'])
  assert.equal(tableDecisions(CATALOGUE).find(x => x.table === 'report_files').kind, 'out')
  assert.equal(tableDecisions(CATALOGUE).find(x => x.table === 'platform_secrets').reason, 'Secrets and keys')
})

test('every subject and starter file is gathered, in its order', async () => {
  // A file is gathered when it exports `subjects` (or `starters`); one that
  // still has a default export, or forgot its order, would be left out or
  // put last without a word.
  for (const [folder, name] of [['catalogue', 'subjects'], ['starters', 'starters']]) {
    const dir = new URL('../src/reports/' + folder + '/', import.meta.url)
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'index.js')) {
      const mod = await import(new URL(file, dir).href)
      assert.ok(!('default' in mod), folder + '/' + file + ' has a default export: name it `' + name + '`')
      if (name in mod) {
        assert.ok(Number.isFinite(mod.order), folder + '/' + file + ' needs `export const order = <number>`')
        const list = folder === 'catalogue' ? CATALOGUE_FILES : STARTER_FILES
        assert.ok(list.some(([f]) => f === file), folder + '/' + file + ' is missing from ' + folder + '/files.js')
      }
      else assert.ok(!('order' in mod) && !('decisions' in mod), folder + '/' + file + ' has an order or decisions but no `' + name + '`')
    }
  }
  // The catalogue's subjects are the files' subjects, file by file in their
  // order, then those worked out from all the others (Report runs).
  const files = gather(CATALOGUE_FILES, 'subjects')
  const isFn = f => typeof f.module.subjects === 'function'
  const listed = files.filter(f => !isFn(f)).flatMap(f => f.module.subjects)
  const keys = [...listed, ...files.filter(isFn).flatMap(f => f.module.subjects(listed, AREAS))].map(s => s.key)
  assert.deepEqual(keys, Object.keys(CATALOGUE.subjects))
  assert.equal(keys.at(-1), 'group.report_runs')
  const starterFiles = gather(STARTER_FILES, 'starters')
  assert.deepEqual(starterFiles.flatMap(f => f.module.starters.map(s => s.key)), STARTERS.map(s => s.key))
  // Every file's decisions are gathered: each of its tables has its decision.
  const all = tableDecisions(CATALOGUE)
  for (const f of gather(CATALOGUE_FILES, 'decisions')) {
    const d = f.module.decisions
    for (const t of d.settings || []) assert.ok(all.some(x => x.table === t && x.kind === 'settings'), f.file + ': ' + t)
    for (const [reason, list] of Object.entries(d.out || {})) for (const t of list) assert.ok(all.some(x => x.table === t && x.kind === 'out' && x.reason === reason), f.file + ': ' + t)
  }
})

test('a table nobody has decided on, one decided twice and a stale name are each caught', () => {
  const d = checkDecisions(CATALOGUE, [...tables.filter(t => t !== 'nav_items'), 'brand_new_table'])
  assert.deepEqual(d.missing, ['brand_new_table'])
  assert.deepEqual(d.gone, ['nav_items'])
  // A subject's table that is also listed by hand counts twice.
  const twice = checkDecisions({ subjects: { ...CATALOGUE.subjects, x: { key: 'x', from: { table: 'tenants', tables: ['tenants'] } } } }, tables)
  assert.deepEqual(twice.twice, ['tenants'])
})

test('every id column of a table a subject reads is linked, offered or left out on purpose', t => {
  const cover = tableCoverage(CATALOGUE, columns)
  assert.deepEqual(cover.derived, ['till.takers', 'sales.checks', 'sales.dishes', 'sales.tenders', 'online.sales', 'cash.days', 'cash.weeks', 'rota.staff_weeks', 'rota.weeks', 'rota.days', 'rota.pot_weeks', 'rota.tip_shares', 'rota.tip_moves', 'vouchers.balances', 'stock.on_hand', 'stock.moves', 'stock.count_lines', 'stock.adjustments', 'stock.waste', 'stock.transfers', 'stock.variance', 'stock.food_cost', 'stock.suggestions', 'recipes.costs', 'recipes.cost_history', 'recipes.coverage', 'recipes.margins', 'recipes.engineering', 'recipes.allergen_venues', 'recipes.allergen_gaps', 'safety.days', 'local.weather', 'local.weather_hours'])
  // Every table a subject reads as it is, is a table of the database.
  assert.deepEqual(cover.tables.map(x => x.table).filter(x => !tables.includes(x)), [])

  const undecided = cover.tables.flatMap(x => x.idsUndecided.map(c => x.table + '.' + c))
  assert.deepEqual(undecided, [], 'id columns with no link: add one(...) to the subject, or the column to its skip list')
  const stale = cover.tables.flatMap(x => x.stale.map(c => x.table + '.' + c))
  assert.deepEqual(stale, [], 'skip lists naming a column that is gone, or one a field reads after all')
  const unknown = cover.tables.flatMap(x => x.unknown.map(c => x.table + '.' + c))
  assert.deepEqual(unknown, [], 'a subject reads a column its table doesn\'t have')

  // Other columns nobody has looked at yet don't fail the test (a new column
  // mustn't hold a deploy up): they are listed, with how many are waiting.
  // Offer each as a field, or add it to its subject's skip list.
  const waiting = cover.tables.filter(x => x.notOffered.length)
  t.diagnostic('Columns not offered yet: ' + waiting.reduce((n, x) => n + x.notOffered.length, 0))
  for (const x of waiting) t.diagnostic('  ' + x.table + ': ' + x.notOffered.join(', '))
})

test('a new column on a known table is listed, and a new id column is asked about', () => {
  const more = [
    ...columns,
    { table: 'pos_checks', column: 'weather', type: 'text' },
    { table: 'pos_checks', column: 'driver_id', type: 'uuid' },
    { table: 'bookings', column: 'handed_to', type: 'uuid' },
    { table: 'orders', column: 'courier_id', type: 'text' },
  ]
  const cover = tableCoverage(CATALOGUE, more)
  const of = name => cover.tables.find(x => x.table === name)
  assert.deepEqual(of('pos_checks').notOffered, ['weather', 'driver_id'])
  assert.deepEqual(of('pos_checks').idsUndecided, ['driver_id'])
  assert.deepEqual(of('bookings').idsUndecided, ['handed_to'])
  assert.deepEqual(of('orders').idsUndecided, ['courier_id'])
  // A column that is taken away while a subject still reads it, or still skips it.
  const fewer = tableCoverage(CATALOGUE, columns.filter(c => !(c.table === 'bookings' && ['covers', 'manage_token'].includes(c.column))))
  assert.deepEqual(fewer.tables.find(x => x.table === 'bookings').unknown, ['covers'])
  assert.deepEqual(fewer.tables.find(x => x.table === 'bookings').stale, ['manage_token'])
})

test('what each subject uses of its table: its own columns, and the far side of links', () => {
  const { tables: use } = columnUse(CATALOGUE)
  // A check's lines are found by the lines' own check_id (the "many" link on checks).
  assert.ok(use.get('pos_check_lines').used.has('check_id'))
  // A field written as SQL counts for the columns it reads.
  assert.ok(use.get('menu_items').used.has('image_url'), 'has_photo reads image_url')
  assert.ok(use.get('order_promotions').used.has('combo_item_id'), 'kind reads combo_item_id')
  assert.ok(use.get('pos_days').used.has('figures'))
  assert.ok(use.get('bookings').used.has('tenant_id'))
  assert.ok(use.get('bookings').skipped.has('manage_token'))
  assert.ok(!use.get('bookings').used.has('manage_token'))

  // The far side: a "many" link's column is on the other subject's rows, and
  // a "one" link's `on` names a column of the row it leads to.
  const bare = (key, table, links = {}) => ({ key, from: { table, sql: null, tables: [table] }, id: { sql: '{t}.id' }, tenant: 'tenant_id', where: null, fields: {}, measures: {}, links, skip: [] })
  const tiny = { subjects: {
    a: bare('a', 'ta', { bs: { key: 'bs', to: 'b', many: true, sql: '{t}.a_ref' }, b: { key: 'b', to: 'b', many: false, sql: '{t}.b_code', on: 'code' } }),
    b: bare('b', 'tb'),
  } }
  const u = columnUse(tiny).tables
  assert.deepEqual([...u.get('ta').used].sort(), ['b_code', 'id', 'tenant_id'])
  assert.deepEqual([...u.get('tb').used].sort(), ['a_ref', 'code', 'id', 'tenant_id'])
})

test('nothing secret is read, every module asked for exists, and no SQL leaves the server', () => {
  assert.deepEqual(secretsRead(CATALOGUE), [])
  // The check itself catches a template that reads one.
  const leaky = { subjects: { x: { key: 'x', from: { table: 'cash_staff', sql: null, tables: ['cash_staff'] }, id: { sql: '{t}.id' }, where: null, fields: { pin: { key: 'pin', sql: '{t}.pin_hash' } }, measures: {}, links: {} } } }
  assert.deepEqual(secretsRead(leaky), [{ where: 'x field pin', column: 'pin_hash' }])
  // Subjects written as their own SELECT name their columns one by one (no SELECT *, no x.*; a times sign is fine): none of them a secret.
  for (const s of Object.values(CATALOGUE.subjects)) {
    if (s.from.sql) assert.doesNotMatch(s.from.sql, /\bselect\s+(distinct\s+)?\*|,\s*\*|\w\.\*|pin_hash|secret_hash|manage_token|public_token|poll_key|push_token/, s.key)
  }

  for (const m of CATALOGUE_MODULES) assert.ok(MODULE_KEYS.includes(m), m)
  assert.deepEqual([...CATALOGUE_MODULES].sort(), [
    'ai_assistant', 'bookings', 'cash_recon', 'checklists', 'costing', 'customers', 'email_templates', 'feature_requests', 'food_safety', 'hs_action_log',
    'issue_log', 'local_info', 'loyalty', 'loyalty_members', 'menus', 'nav_designer', 'pos_reports', 'pos_setup', 'promotions', 'purchasing', 'purchasing_setup',
    'recipes', 'reports', 'rota', 'rota_pay', 'rota_tips', 'screens', 'staff', 'stock', 'team', 'venues', 'vouchers', 'web_orders', 'website',
  ])
  for (const s of Object.values(CATALOGUE.subjects)) {
    assert.ok(AREAS.some(a => a.key === s.area), s.key + ' area')
    // Only the venue list and the role names are open to everyone who can use
    // reports (every signed-in person sees the role names, on Team and Access),
    // and each person's own usage record (its rule reads {me}: only theirs).
    if (!['venue', 'group.roles', 'usage.mine'].includes(s.key)) assert.ok(s.module, s.key + ' needs a module')
    if (!s.module && s.key !== 'venue' && s.key !== 'group.roles') assert.match(s.where || '', /\{me\}/, s.key + ' with no module is the person\'s own')
    assert.ok(s.about.length > 20, s.key + ' says what it is')
    for (const f of Object.values(s.fields)) assert.ok(f.label && f.type, s.key + '.' + f.key)
  }

  const everything = Object.fromEntries(MODULE_KEYS.map(k => [k, 'manage']))
  const view = catalogueView(everything)
  const text = JSON.stringify(view)
  assert.doesNotMatch(text, /\{t\}|SELECT |"sql"|"col"|"from"|"where"|"tenant"|"skip"|tenant_id/)
  assert.equal(Object.keys(view.subjects).length, Object.keys(CATALOGUE.subjects).length)
  assert.deepEqual(view.areas, AREAS)
  // Personal data is marked for the builder.
  assert.equal(view.subjects['bookings.bookings'].fields.guest_notes.pii, true)
  assert.equal(view.subjects['online.orders'].fields.allergy_note.pii, true)
  assert.equal(view.subjects['guests.customers'].fields.notes.pii, true)

  // A field can need several modules, every one of them (an item's share of food sales: pounds over sales).
  assert.equal(canSee({ needs: ['costing', 'pos_reports'] }, { costing: 'view', pos_reports: 'view' }), true)
  assert.equal(canSee({ needs: ['costing', 'pos_reports'] }, { pos_reports: 'view' }), false, 'till reports alone')
  assert.equal(canSee({ needs: ['costing', 'pos_reports'] }, { costing: 'manage' }), false, 'Costing alone')
  assert.equal(canSee({ needs: 'costing' }, { costing: 'view' }), true)
  assert.equal(canSee({}, {}), true)
  const share = CATALOGUE.subjects['stock.variance'].fields.share_pct
  assert.deepEqual(share.needs, ['costing', 'pos_reports'])
  const stockAndTill = catalogueView({ stock: 'view', pos_reports: 'view', reports: 'use' })
  assert.ok(!stockAndTill.subjects['stock.variance'].fields.share_pct, 'not offered without Costing view')
  assert.ok(stockAndTill.subjects['stock.variance'].fields.unexplained, 'the quantities are')
  assert.ok(catalogueView({ stock: 'view', pos_reports: 'view', costing: 'view' }).subjects['stock.variance'].fields.share_pct)
  assert.ok(!catalogueView({ costing: 'view' }).subjects['stock.food_cost'].fields.over_band, 'over the band needs till reports view')
})

test('what was said to Pepper and a new location\'s plan are never read', () => {
  // Pepper's changes keep what was asked and answered, its chats their title,
  // prompt and the website guest's key, and a new location the words typed
  // and Pepper's plan: none of it may reach a report.
  const NEVER = {
    ai_actions: ['input', 'result'],
    ai_conversations: ['title', 'system_prompt', 'guest_key'],
    store_openings: ['input', 'steps', 'ai', 'overrides', 'plan', 'results'],
  }
  const { tables: use } = columnUse(CATALOGUE)
  for (const [table, cols] of Object.entries(NEVER)) {
    const u = use.get(table)
    assert.ok(u, table + ' is read by a subject')
    for (const c of cols) {
      assert.ok(u.skipped.has(c), table + '.' + c + ' is left out on purpose')
      assert.ok(!u.used.has(c), table + '.' + c + ' is never read')
    }
  }
  // Nor from another subject's SQL: these tables are named only as their own subjects' rows.
  const named = new RegExp('\\b(' + Object.keys(NEVER).join('|') + ')\\b')
  for (const s of Object.values(CATALOGUE.subjects)) {
    const texts = [
      s.from.sql, s.id.sql, s.where,
      ...Object.values(s.fields).flatMap(f => [f.sql, f.bound]),
      ...Object.values(s.measures).flatMap(m => [m.sql, m.where]),
      ...Object.values(s.links).map(l => l.sql),
    ]
    for (const t of texts) if (t) assert.doesNotMatch(String(t), named, s.key)
  }
})

test('every kind of till change has its words in reports', () => {
  // Till activity and Changes refused name each event type: a new type the
  // till sends must get words, and words for a type that is gone go.
  assert.deepEqual(TILL_EVENT_TYPES.filter(t => !EVENT_LABELS[t]), [])
  assert.deepEqual(Object.keys(EVENT_LABELS).filter(t => !TILL_EVENT_TYPES.includes(t)), [])
})

test('every field, grouping, figure and link of every subject runs', async () => {
  // Manage on every module: some subjects ask for more than View.
  const levels = Object.fromEntries([...CATALOGUE_MODULES, 'reports'].map(k => [k, 'manage']))
  const run = runner(ids.a)
  const failed = []
  let ran = 0
  const attempt = async (what, spec) => {
    try { await run(spec, {}, { levels }); ran++ } catch (e) { failed.push(what + ': ' + (e.problems || [e.message]).join(' | ').slice(0, 300)) }
  }
  for (const s of Object.values(CATALOGUE.subjects)) {
    // A subject reached only through links (a day's Cash Recon report) can't
    // start a report: its fields run through the links that lead to it (below).
    if (s.hidden) {
      await assert.rejects(run({ kind: 'list', subject: s.key, rows: [{ field: Object.keys(s.fields)[0] }] }, {}, { levels }), /nothing to report on/, s.key)
      continue
    }
    const fields = Object.keys(s.fields)
    // Its fields as a list, 25 at a time.
    for (let i = 0; i < fields.length; i += 25) await attempt(s.key + ' list', { kind: 'list', subject: s.key, rows: fields.slice(i, i + 25).map(f => ({ field: f })) })
    // Each field as a grouping, with each way a date or a moment can be grouped.
    for (const f of Object.values(s.fields)) {
      const buckets = bucketsFor(f.type).length ? bucketsFor(f.type) : [null]
      for (const b of buckets) {
        await attempt(s.key + ' by ' + f.key + (b ? ':' + b : ''), { kind: 'summary', subject: s.key, rows: [{ field: f.key, ...(b ? { bucket: b } : {}) }], values: [{ agg: 'count' }] })
      }
    }
    // Its figures, 15 at a time.
    const ms = Object.keys(s.measures)
    for (let i = 0; i < ms.length; i += 15) await attempt(s.key + ' figures', { kind: 'summary', subject: s.key, values: ms.slice(i, i + 15).map(m => ({ measure: m })) })
    for (const l of Object.values(s.links)) {
      const to = CATALOGUE.subjects[l.to]
      if (l.many) {
        // A figure of the rows that point at this one, and "has any".
        const m = Object.values(to.measures).find(x => !x.ratio && ['sum', 'count'].includes(x.agg))
        if (m) await attempt(s.key + ' ' + l.key + '.' + m.key, { kind: 'summary', subject: s.key, values: [{ measure: l.key + '.' + m.key }] })
        await attempt(s.key + ' has ' + l.key, { kind: 'summary', subject: s.key, values: [{ agg: 'count' }], filters: [{ has: l.key, where: [] }] })
      } else {
        // The row it points at: grouped by its name (by every field of one
        // reached only through links), filtered and counted by the link itself.
        const fs = to.hidden ? Object.keys(to.fields) : [to.name || Object.keys(to.fields)[0]]
        for (const f of fs) {
          const b = bucketsFor(to.fields[f].type)[0]
          await attempt(s.key + ' by ' + l.key + '.' + f, { kind: 'summary', subject: s.key, rows: [{ field: l.key + '.' + f, ...(b ? { bucket: b } : {}) }], values: [{ agg: 'count' }] })
        }
        await attempt(s.key + ' filtered by ' + l.key, { kind: 'summary', subject: s.key, values: [{ agg: 'count' }, { agg: 'count_distinct', field: l.key }], filters: [{ field: l.key, op: 'not_empty' }] })
      }
    }
    // A dated subject over a period, by week, against the period before.
    if (s.fields.date) {
      await attempt(s.key + ' over a period', {
        kind: 'summary', subject: s.key,
        params: [{ key: 'period', type: 'period', default: { relative: 'this_month' } }],
        rows: [{ field: 'date', bucket: 'week' }], values: [{ agg: 'count' }],
        filters: [{ field: 'date', op: 'in_period', param: 'period' }],
        compare: { with: 'previous_period' },
      })
    }
    // The columns a list of it starts with, in its usual order.
    if (s.list.length) await attempt(s.key + ' usual list', { kind: 'list', subject: s.key, rows: s.list.map(f => ({ field: f })), sort: s.sort })
  }
  assert.deepEqual(failed, [])
  assert.ok(ran > 500, 'ran ' + ran)
})
