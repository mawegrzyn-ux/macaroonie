// The copy each evaluation trial starts from (api/eval/copy.mjs): whatever a
// trial did, putting it back leaves every row of every table exactly as the
// tenant filled through the API was, with nothing of the trial left in the
// API's memory or still to land.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'
import { evalScripts } from './support/evalScript.mjs'

const claude = await startFakeClaude()
const { closeApp, sql, ok } = await import('./support/app.mjs')
const { cleanTenant, loadTasks, runTask, trialTenant } = await import('../eval/harness.mjs')
const { keepCopy, putBack } = await import('../eval/copy.mjs')
const { scriptTask } = evalScripts(claude)
test.after(async () => { await claude.close(); await closeApp() })

const tables = async () => (await sql`
  SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') ORDER BY 1`).map(r => r.relname)
/** Every table's rows as one checksum and a count: { table: 'md5:rows' }. */
async function everyRow() {
  const parts = (await tables()).map(t => `SELECT '${t}' AS t, md5(coalesce(string_agg(x::text, ',' ORDER BY x::text), '')) || ':' || count(*) AS h FROM public."${t}" x`)
  return Object.fromEntries((await sql.unsafe(parts.join(' UNION ALL '))).map(r => [r.t, r.h]))
}
const differs = (a, b) => Object.keys({ ...a, ...b }).filter(t => a[t] !== b[t])
/** The triggers and security rules that are switched on, which putting back turns off and on. */
const guards = async () => ({
  triggers: await sql`SELECT tgrelid::regclass::text AS t, tgname, tgenabled FROM pg_trigger ORDER BY 1, 2`,
  rules: await sql`SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`,
})

// `now` is when the copy was made, given wherever it is put back, so the hour
// may turn while this file runs.
let first, filled, on, now
test.before(async () => {
  const ctx = await cleanTenant()
  first = { tenantId: ctx.tenantId, ids: ctx.ids }
  now = await keepCopy(first)
  filled = await everyRow()
  on = await guards()
})

test('the copy is of a filled tenant, every table of it', () => {
  const withRows = Object.values(filled).filter(h => !h.endsWith(':0')).length
  assert.ok(withRows > 200, withRows + ' tables with rows')
})

test('after a trial that booked a table, everything is as it was', async () => {
  const task = (await loadTasks()).find(t => t.id === 'book_table')
  const r = await runTask(task, { now, before: (t, ctx) => scriptTask(t, ctx) })
  assert.equal(r.pass, true, r.reason)
  const after = differs(filled, await everyRow())
  for (const t of ['bookings', 'ai_messages', 'ai_requests']) assert.ok(after.includes(t), t + ' was changed by the trial')
  const back = await trialTenant({ now })
  assert.equal(back.tenantId, first.tenantId)
  assert.deepEqual(back.ids, first.ids)
  assert.deepEqual(differs(filled, await everyRow()), [])
})

test('rows changed, removed or added in any table are put right, the platform\'s tables too', async () => {
  await sql`UPDATE tenants SET name = 'Changed'`
  await sql`DELETE FROM venues WHERE id = ${first.ids.venue2}`
  await sql`DELETE FROM recipe_lines`
  await sql`UPDATE bookings SET covers = covers + 1`
  await sql`DELETE FROM platform_admins`
  await sql`INSERT INTO platform_settings (name, value) VALUES ('left_behind', '{}')`
  assert.ok(differs(filled, await everyRow()).length > 5)
  assert.ok(await putBack({ now }))
  assert.deepEqual(differs(filled, await everyRow()), [])
  assert.deepEqual(await guards(), on, 'the triggers and security rules are on as before')
})

test('work a trial left running is waited for, and none of it is left', async () => {
  // It has only read so far, so no lock of its own holds the copy up.
  const late = sql.begin(async tx => {
    await tx`SELECT 1 FROM pg_class LIMIT 1`
    await new Promise(resolve => setTimeout(resolve, 250))
    await tx`UPDATE venues SET name = 'Late'`
  })
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.ok(await putBack({ now }))
  await late
  assert.deepEqual(differs(filled, await everyRow()), [])
})

test('what the API remembered of a report is forgotten: the same question counts the rows there now', async () => {
  const ask = async ctx => ok(ctx.owner.post('/api/reports/preview', { spec: { subject: 'bookings.bookings', kind: 'summary', values: [{ measure: 'made' }] } }), 'ask for a report')
  const ctx = await trialTenant({ now })
  await sql`DELETE FROM bookings WHERE tenant_id = ${ctx.tenantId}`
  const none = await ask(ctx)
  assert.ok((await ask(ctx)).meta.cached_at, 'the API remembers a report for a minute')
  const again = await ask(await trialTenant({ now }))
  assert.ok(!again.meta.cached_at, 'not a remembered answer')
  assert.notDeepEqual(again.rows, none.rows)
})

test('a copy isn\'t used once it is old, or past the turn of an hour', async () => {
  assert.equal(await putBack({ now: now + 11 * 60_000 }), null)
  assert.equal(await putBack({ now: (Math.floor(now / 3600_000) + 1) * 3600_000 }), null)
  assert.equal(await putBack({ now: now - 60 * 60_000 }), null)
})
