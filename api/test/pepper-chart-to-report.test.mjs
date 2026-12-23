// A table or chart from Pepper's chat kept as a report or put on a dashboard
// (23 Dec 2026, pepper.chart-to-report): show_table / show_chart with
// from_data keep the answer they came from (ask_data's plan, or a report
// run_report ran as it is) in the card; POST
// /api/ai/conversations/:id/cards/:toolUseId/keep builds the report again from
// that plan through the report routes as the person, so the report re-reads
// the data and never keeps the figures Pepper passed in, and puts it on one
// of the group's dashboards. What was done is a hidden note in the chat.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')
const { sellTwoDays } = await import('./support/tillDays.mjs')
const { forgetReportResults } = await import('../src/reports/run.js')

let ids, filled, owner, operator, ownerB, venue
const text = s => [{ type: 'text', text: s }]

const PLAN = {
  subject: 'till.checks',
  by: [{ field: 'server.name' }],
  figures: [{ figure: 'net_sales' }],
  period: { relative: 'today' },
}
// Figures Pepper "drew": nothing like the data, so a report that kept them would show.
const MADE_UP = 987654.32
const CHART = { kind: 'bar', title: 'Zkc sales by server', labels: ['Someone'], series: [{ label: 'Net sales', values: [MADE_UP], format: 'money' }] }

test.before(async () => {
  ids = await resetAndSeed()
  filled = await fillTenant(A.owner, ids.a, { reports: false })
  assert.deepEqual(filled.failed, [], 'fixtures: ' + JSON.stringify(filled.failed).slice(0, 600))
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  ownerB = as(B.owner, ids.b)
  await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc', reports: false })
  venue = filled.ids.venue
  await sellTwoDays({ owner, tenantId: ids.a, filled })
})
test.after(async () => { await claude.close(); await closeApp() })
test.beforeEach(async () => {
  forgetReportResults()
  claude.script.length = 0
  if (ids) await sql`UPDATE report_runs SET created_at = created_at - interval '5 minutes' WHERE tenant_id = ${ids.a}`
})

/** A chat that asks, then draws: the stand-in model's calls in order. */
async function chatWith(who, calls, message = 'Sales by server today, as a chart') {
  claude.requests.length = 0
  for (const c of calls) claude.script.push(() => ({ stop_reason: 'tool_use', content: [c] }))
  claude.script.push(() => ({ stop_reason: 'end_turn', content: text('There it is.') }))
  return ok(who.post('/api/ai/chat', { message }))
}
const resultOf = (id, n = -1) => {
  const blocks = claude.requests.at(n).body.messages.flatMap(m => (Array.isArray(m.content) ? m.content : []))
  return blocks.find(b => b.type === 'tool_result' && b.tool_use_id === id)
}
const keep = (who, conv, id, body) => who.post('/api/ai/conversations/' + conv + '/cards/' + id + '/keep', body)
const reportsNamed = async name => (await sql`SELECT id, spec FROM reports WHERE tenant_id = ${ids.a} AND name = ${name}`)

test('a chart of an ask_data answer is kept as a report that reads the data again', async () => {
  const r = await chatWith(owner, [
    { type: 'tool_use', id: 'toolu_k1', name: 'ask_data', input: { plan: PLAN } },
    { type: 'tool_use', id: 'toolu_k2', name: 'show_chart', input: { ...CHART, from_data: true } },
  ])
  const card = r.items.find(i => i.type === 'chart')
  assert.ok(card, JSON.stringify(r.items.map(i => i.type)))
  assert.deepEqual(card.keep, { kind: 'plan', name: 'Zkc sales by server' })
  assert.ok(!JSON.stringify(card).includes('till.checks') && !('source' in card.chart), 'the browser gets no plan')
  const shown = JSON.parse(resultOf('toolu_k2').content[0].text).shown
  assert.match(shown, /offers Save as a report and Add to a dashboard/)

  // Nothing saved before the person keeps it.
  assert.equal((await reportsNamed('Zkc kept')).length, 0)
  const saved = await keep(owner, r.conversation_id, 'toolu_k2', { action: 'report', name: 'Zkc kept' })
  assert.equal(saved.status, 200, saved.body)
  const [row] = await reportsNamed('Zkc kept')
  assert.ok(row, 'saved')
  assert.equal(row.spec.subject, 'till.checks')
  assert.equal(row.spec.view.kind, 'bar', 'drawn as the card was')
  assert.deepEqual(saved.json.kept.report, { id: row.id, name: 'Zkc kept' })
  const item = saved.json.items.find(i => i.tool_use_id === 'toolu_k2')
  assert.deepEqual(item.kept.report, { id: row.id, name: 'Zkc kept' })
  assert.ok(!saved.json.items.some(i => i.type === 'note' && /saved the chart/.test(i.text)), 'the note is hidden in the chat')

  // The report runs from the data: the real figures, never Pepper's.
  const run = await ok(owner.post('/api/reports/' + row.id + '/run', { params: {} }))
  assert.ok(run.rows?.length, 'it has rows')
  assert.ok(!JSON.stringify(run).includes(String(MADE_UP)), 'not the figures Pepper passed in')
  const asked = await ok(owner.post('/api/reports/plan', { plan: PLAN, rows: 50 }))
  assert.deepEqual(run.rows, asked.result.rows, 'the same rows the plan gives')

  // A second Save answers with the first; no second report.
  const again = await keep(owner, r.conversation_id, 'toolu_k2', { action: 'report', name: 'Zkc kept twice' })
  assert.equal(again.status, 200, again.body)
  assert.equal(again.json.already, true)
  assert.equal((await reportsNamed('Zkc kept twice')).length, 0)

  // On a dashboard: the same report, no new one.
  const board = await ok(owner.post('/api/custom-dashboards/dashboards', { venue_id: venue, name: 'Zkc board' }))
  const on = await keep(owner, r.conversation_id, 'toolu_k2', { action: 'dashboard', dashboard_id: board.id })
  assert.equal(on.status, 200, on.body)
  const widgets = await sql`SELECT widget_type, settings, title_override FROM hs_dashboard_widgets WHERE tenant_id = ${ids.a} AND dashboard_id = ${board.id}`
  assert.equal(widgets.length, 1)
  assert.equal(widgets[0].widget_type, 'report')
  assert.equal(widgets[0].settings.report, row.id)
  assert.equal(widgets[0].title_override, 'Zkc kept')
  const onItem = on.json.items.find(i => i.tool_use_id === 'toolu_k2')
  assert.equal(onItem.kept.dashboards[0].name, 'Zkc board')
  assert.equal(onItem.kept.report.id, row.id)

  // The model reads what was done on its next message, without the markers.
  claude.script.push(() => ({ stop_reason: 'end_turn', content: text('Noted.') }))
  await ok(owner.post('/api/ai/chat', { conversation_id: r.conversation_id, message: 'Thanks' }))
  const sent = JSON.stringify(claude.requests.at(-1).body.messages)
  assert.match(sent, /saved the chart as the report \\"Zkc kept\\"/)
  assert.match(sent, /on the dashboard \\"Zkc board\\"/)
  assert.ok(!sent.includes('_kept') && !sent.includes('_card'), 'no markers reach the model')

  // After a reload the card still says so.
  const reloaded = await ok(owner.get('/api/ai/conversations/' + r.conversation_id))
  const later = reloaded.items.find(i => i.tool_use_id === 'toolu_k2')
  assert.equal(later.kept.report.id, row.id)
  assert.equal(later.kept.dashboards.length, 1)
})

test('a table card is kept as a table; a card with no answer behind it can\'t be kept', async () => {
  const r = await chatWith(owner, [
    { type: 'tool_use', id: 'toolu_t1', name: 'ask_data', input: { plan: { ...PLAN, chart: { kind: 'line' } } } },
    { type: 'tool_use', id: 'toolu_t2', name: 'show_table', input: { title: 'Zkt table', columns: [{ label: 'Server' }, { label: 'Net', format: 'money' }], rows: [['A', 1]], from_data: true } },
    { type: 'tool_use', id: 'toolu_t3', name: 'show_table', input: { title: 'Zkt worked out', columns: [{ label: 'X' }], rows: [['1']] } },
  ])
  const t2 = r.items.find(i => i.tool_use_id === 'toolu_t2')
  assert.equal(t2.keep.kind, 'plan')
  assert.equal(r.items.find(i => i.tool_use_id === 'toolu_t3').keep, undefined, 'no from_data: nothing to keep')
  const kept = await keep(owner, r.conversation_id, 'toolu_t2', { action: 'report' })
  assert.equal(kept.status, 200, kept.body)
  const [row] = await reportsNamed('Zkt table')
  assert.equal(row.spec.view.kind, 'table', 'a table card saves a table, whatever the plan drew')

  const none = await keep(owner, r.conversation_id, 'toolu_t3', { action: 'report', name: 'Zkt nope' })
  assert.equal(none.status, 422)
  assert.match(none.json.error, /weren't read from a report/)
  assert.equal((await keep(owner, r.conversation_id, 'toolu_nothing', { action: 'report' })).status, 404)
  assert.equal((await keep(owner, r.conversation_id, 'toolu_t1', { action: 'report' })).status, 404, 'only a table or chart card')
})

test('from_data with no answer, or a report run for another period, keeps nothing and says why', async () => {
  const r = await chatWith(owner, [
    { type: 'tool_use', id: 'toolu_n1', name: 'show_chart', input: { ...CHART, from_data: true } },
    { type: 'tool_use', id: 'toolu_n2', name: 'run_report', input: { report: 'starter:till_sales_by_day', period: { relative: 'last_n_days', n: 3 } } },
    { type: 'tool_use', id: 'toolu_n3', name: 'show_chart', input: { ...CHART, from_data: true } },
  ])
  assert.equal(r.items.find(i => i.tool_use_id === 'toolu_n1').keep, undefined)
  assert.match(JSON.parse(resultOf('toolu_n1').content[0].text).shown, /can't be saved as a report from the card: there is no ask_data or run_report answer/)
  assert.equal(r.items.find(i => i.tool_use_id === 'toolu_n3').keep, undefined)
  assert.match(JSON.parse(resultOf('toolu_n3').content[0].text).shown, /another period or other venues/)
})

test('a run_report answer as it is: the card offers the report itself, and a dashboard', async () => {
  const r = await chatWith(owner, [
    { type: 'tool_use', id: 'toolu_s1', name: 'run_report', input: { report: 'starter:till_sales_by_day' } },
    { type: 'tool_use', id: 'toolu_s2', name: 'show_table', input: { title: 'Days', columns: [{ label: 'Day' }], rows: [['x']], from_data: true } },
  ])
  const card = r.items.find(i => i.tool_use_id === 'toolu_s2')
  assert.equal(card.keep.kind, 'report')
  assert.equal(card.keep.report, 'starter:till_sales_by_day')
  const before = (await sql`SELECT count(*)::int AS n FROM reports WHERE tenant_id = ${ids.a}`)[0].n
  const same = await keep(owner, r.conversation_id, 'toolu_s2', { action: 'report' })
  assert.equal(same.status, 200, same.body)
  assert.equal(same.json.already, true)
  const board = await ok(owner.post('/api/custom-dashboards/dashboards', { venue_id: venue, name: 'Zks board' }))
  assert.equal((await keep(owner, r.conversation_id, 'toolu_s2', { action: 'dashboard', dashboard_id: board.id })).status, 200)
  const [w] = await sql`SELECT settings FROM hs_dashboard_widgets WHERE tenant_id = ${ids.a} AND dashboard_id = ${board.id}`
  assert.equal(w.settings.report, 'starter:till_sales_by_day')
  assert.equal((await sql`SELECT count(*)::int AS n FROM reports WHERE tenant_id = ${ids.a}`)[0].n, before, 'no copy made')
})

test('keeping is the person\'s own, held to their permissions, and to their own group\'s dashboards', async () => {
  const r = await chatWith(owner, [
    { type: 'tool_use', id: 'toolu_p1', name: 'ask_data', input: { plan: PLAN } },
    { type: 'tool_use', id: 'toolu_p2', name: 'show_chart', input: { ...CHART, title: 'Zkp chart', from_data: true } },
  ])
  // Someone else's chat, or another group's: not found.
  assert.equal((await keep(operator, r.conversation_id, 'toolu_p2', { action: 'report' })).status, 404)
  assert.equal((await keep(ownerB, r.conversation_id, 'toolu_p2', { action: 'report' })).status, 404)

  // Another group's dashboard: refused by the dashboards route, nothing saved there.
  const [vb] = await sql`SELECT id FROM venues WHERE tenant_id = ${ids.b} LIMIT 1`
  const boardB = await ok(ownerB.post('/api/custom-dashboards/dashboards', { venue_id: vb.id, name: 'Other board' }))
  const cross = await keep(owner, r.conversation_id, 'toolu_p2', { action: 'dashboard', dashboard_id: boardB.id })
  assert.equal(cross.status, 404, cross.body)
  assert.equal((await sql`SELECT count(*)::int AS n FROM hs_dashboard_widgets WHERE dashboard_id = ${boardB.id}`)[0].n, 0)
  // The report saved before the refusal is kept in the chat: a second try
  // puts that one on, never a copy; the same dashboard twice adds nothing.
  assert.equal((await reportsNamed('Zkp chart')).length, 1, 'saved once')
  const mine = await ok(owner.post('/api/custom-dashboards/dashboards', { venue_id: venue, name: 'Zkp mine' }))
  assert.equal((await keep(owner, r.conversation_id, 'toolu_p2', { action: 'dashboard', dashboard_id: mine.id })).status, 200)
  assert.equal((await reportsNamed('Zkp chart')).length, 1, 'no second copy')
  const twice = await keep(owner, r.conversation_id, 'toolu_p2', { action: 'dashboard', dashboard_id: mine.id })
  assert.equal(twice.json.already, true)
  assert.equal((await sql`SELECT count(*)::int AS n FROM hs_dashboard_widgets WHERE dashboard_id = ${mine.id}`)[0].n, 1, 'one widget')
  assert.equal((await keep(owner, r.conversation_id, 'toolu_p2', { action: 'dashboard', dashboard_id: 'nope' })).status, 400)

  // An operator whose role only views Dashboards can't add to one: the
  // dashboards route's refusal (operators manage them by default).
  const roles = await ok(owner.get('/api/access/roles'))
  const role = roles.find(x => x.key === 'operator')
  const before = role.permissions?.custom_dashboard
  await ok(owner.patch('/api/access/roles/' + role.id, { permissions: { custom_dashboard: 'view' } }))
  const own = await chatWith(operator, [
    { type: 'tool_use', id: 'toolu_o1', name: 'run_report', input: { report: 'starter:till_sales_by_day' } },
    { type: 'tool_use', id: 'toolu_o2', name: 'show_chart', input: { ...CHART, from_data: true } },
  ])
  const board = await ok(owner.post('/api/custom-dashboards/dashboards', { venue_id: venue, name: 'Zkp board' }))
  const op = await keep(operator, own.conversation_id, 'toolu_o2', { action: 'dashboard', dashboard_id: board.id })
  assert.equal(op.status, 403, op.body)
  assert.equal((await sql`SELECT count(*)::int AS n FROM hs_dashboard_widgets WHERE dashboard_id = ${board.id}`)[0].n, 0)
  await ok(owner.patch('/api/access/roles/' + role.id, { permissions: { custom_dashboard: before || 'manage' } }))
  const back = await keep(operator, own.conversation_id, 'toolu_o2', { action: 'dashboard', dashboard_id: board.id })
  assert.equal(back.status, 200, back.body)
})
