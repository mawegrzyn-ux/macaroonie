// A weekly or monthly checklist and the day it is to be done by, everywhere it
// is asked for: To do, the Overview's status, Today and Pepper. Fixed dates in
// January 2027 (the 1st is a Friday), so nothing here depends on the day it runs.
// The rule's own cases: shared/test/checklist-due.test.mjs.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

let ids, owner, V
const lists = {}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zqx Ware', slug: 'zqx-ware', timezone: 'Europe/London' }))).id
  const make = async (key, body) => {
    lists[key] = await ok(owner.post('/api/checklists/templates', { venue_id: V, name: key, ...body }))
    lists[key].item = await ok(owner.post(`/api/checklists/templates/${lists[key].id}/items`, { label: 'Look at it' }))
  }
  await make('Opening', { frequency: 'daily' })
  await make('Audit', { frequency: 'monthly' })
  await make('Extraction', { frequency: 'monthly', due_day_of_month: 15 })
  await make('Deep clean', { frequency: 'weekly' })
})
after(closeApp)

const due = async date => Object.fromEntries((await ok(owner.get(`/api/checklists/due?venue_id=${V}&date=${date}`))).map(d => [d.template.name, d]))
const status = async (from, to = from) => (await ok(owner.get(`/api/dashboard-tiles/hs-status?from=${from}&to=${to}&today=${to}`))).days
  .map(d => d.venues.find(v => v.venue_id === V))
const today = async date => Object.fromEntries((await ok(owner.get(`/api/ops/today?venue_id=${V}&date=${date}&time=10:00`))).tasks
  .filter(t => t.kind === 'checklist').map(t => [t.title, t]))
const tick = (key, date, checked = true) => ok(owner.put('/api/checklists/instance', { template_id: lists[key].id, date, items: [{ template_item_id: lists[key].item.id, checked }] }))

test('a day of its own can be any of the month, or none', async () => {
  const at = `/api/checklists/templates/${lists.Extraction.id}`
  assert.equal((await ok(owner.patch(at, { due_day_of_month: 31 }))).due_day_of_month, 31)
  const refused = await owner.patch(at, { due_day_of_month: 32 })
  assert.ok(refused.status >= 400 && refused.status < 500, String(refused.status))
  assert.equal((await ok(owner.patch(at, { due_day_of_month: null }))).due_day_of_month, null)
  assert.equal((await ok(owner.patch(at, { due_day_of_month: 15 }))).due_day_of_month, 15)
})

test('To do says the day and how near it is', async () => {
  const on = async date => Object.fromEntries(Object.entries(await due(date)).map(([k, d]) => [k, [d.do_by, d.due]]))
  assert.deepEqual(await on('2027-01-01'), {
    Opening: [null, null], Audit: ['2027-01-31', 'early'], Extraction: ['2027-01-15', 'early'], 'Deep clean': ['2027-01-03', 'soon'],
  })
  assert.deepEqual(await on('2027-01-18'), {
    Opening: [null, null], Audit: ['2027-01-31', 'early'], Extraction: ['2027-01-15', 'late'], 'Deep clean': ['2027-01-24', 'early'],
  })
})

test("the Overview doesn't miss a monthly audit on the 1st, and does once its day comes", async () => {
  const counted = v => v.checklists.filter(c => c.counts).map(c => c.name).sort()
  const [first, mid, after, last] = (await Promise.all(['2027-01-01', '2027-01-15', '2027-01-16', '2027-01-31'].map(d => status(d)))).map(d => d[0])
  assert.deepEqual(counted(first), ['Opening'])
  assert.equal(first.expected, 1)
  assert.deepEqual(counted(mid), ['Extraction', 'Opening'])
  assert.deepEqual(counted(after), ['Extraction', 'Opening'])
  assert.deepEqual(counted(last), ['Audit', 'Deep clean', 'Extraction', 'Opening'])
  const row = (v, name) => v.checklists.find(c => c.name === name)
  assert.deepEqual([row(first, 'Audit').due, row(mid, 'Extraction').due, row(after, 'Extraction').due], ['early', 'today', 'late'])
})

test('the day is green with its daily list done, whatever has time left', async () => {
  await tick('Opening', '2027-01-05')
  const [v] = await status('2027-01-05')
  assert.deepEqual([v.status, v.completed, v.expected], ['green', 1, 1])
})

test('ticked before its day it is done for the month, and a new month asks again', async () => {
  await tick('Extraction', '2027-02-02')
  const feb = await due('2027-02-15')
  assert.deepEqual([feb.Extraction.due, feb.Extraction.do_by], ['done', '2027-02-15'])
  const [v] = await status('2027-02-20')
  assert.equal(v.checklists.find(c => c.name === 'Extraction').completed, true)
  assert.equal((await due('2027-03-16')).Extraction.due, 'late')
})

test("Today leaves it out until a little before its day, then later, now and late", async () => {
  const on = async (date, name) => { const t = (await today(date))[name]; return t ? [t.group, t.detail] : null }
  assert.equal(await on('2027-01-01', 'Audit'), null)
  assert.deepEqual(await on('2027-01-24', 'Audit'), ['later', '0 of 1 ticked · by Sun 31 Jan'])
  assert.deepEqual(await on('2027-01-31', 'Audit'), ['now', '0 of 1 ticked · by the end of today'])
  assert.deepEqual(await on('2027-01-16', 'Extraction'), ['late', '0 of 1 ticked · it was for Fri 15 Jan'])
  assert.deepEqual(await on('2027-01-01', 'Opening'), ['now', '0 of 1 ticked'])
})

test('Pepper knows what has time left and what is late', async () => {
  const quiet = { info() {}, warn() {}, error() {}, debug() {} }
  const who = { sub: A.owner, email: A.owner + '@test.local' }
  const ctx = makeContext({ app: await getApp(), channel: 'staff_mcp', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + A.owner }, principal: who, actor: who.email })
  const run = (name, date) => { const t = audienceTools('staff').find(x => x.name === name); return t.run(ctx, parseInput(t, { venue_id: V, date })) }
  const early = (await run('hs_status', '2027-01-01')).venues[0].checklists
  const named = (rows, name) => rows.find(c => c.name === name)
  assert.equal(named(early, 'Audit').done, 'not yet, there is time')
  assert.match(named(early, 'Audit').do_by, /31 January/)
  const late = named((await run('hs_status', '2027-01-16')).venues[0].checklists, 'Extraction')
  assert.deepEqual([late.done, late.late], ['no', true])
  const rows = (await run('checklists_due', '2027-01-16')).checklists
  assert.equal(named(rows, 'Extraction').late, true)
  assert.match(named(rows, 'Audit').do_by, /31 January/)
  assert.equal(named(rows, 'Opening').do_by, undefined)
})

test('the change that made the day count: the form\'s own first choices go to the end, a day someone picked stays', async () => {
  const fs = await import('node:fs')
  const file = fs.readFileSync(new URL('../../migrations/447_hs_checklist_do_by.sql', import.meta.url), 'utf8')
  await sql`UPDATE checklist_templates SET due_day_of_month = 1 WHERE id = ${lists.Audit.id}`
  await sql`UPDATE checklist_templates SET due_day_of_week = 1 WHERE id = ${lists['Deep clean'].id}`
  await sql.begin(tx => tx.unsafe(file))
  const rows = await sql`SELECT name, due_day_of_week AS w, due_day_of_month AS m FROM checklist_templates WHERE venue_id = ${V} AND frequency <> 'daily' ORDER BY name`
  assert.deepEqual(rows.map(r => ({ ...r })), [{ name: 'Audit', w: null, m: null }, { name: 'Deep clean', w: null, m: null }, { name: 'Extraction', w: null, m: 15 }])
})
