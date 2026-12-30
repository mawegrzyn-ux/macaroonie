// No statement of the API runs without end (outstanding 838): every pool's
// connections start with a time limit, and a transaction can set its own.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { closeApp } from './support/app.mjs'
import { resetAndSeed } from './support/seed.mjs'
import { sql, systemSql, reportSql, withTenant, withSystem, withReport, STATEMENT_MS } from '../src/config/db.js'

let ids
const limit = async q => (await q`SELECT setting::int AS ms FROM pg_settings WHERE name = 'statement_timeout'`)[0].ms

before(async () => { ids = await resetAndSeed() })
after(closeApp)

test('every pool has the limit, in a transaction and out of one', async () => {
  assert.equal(STATEMENT_MS, 300_000)
  for (const [name, q] of Object.entries({ sql, systemSql, reportSql })) assert.equal(await limit(q), STATEMENT_MS, name)
  assert.equal(await withTenant(ids.a, limit), STATEMENT_MS, 'withTenant')
  assert.equal(await withSystem(limit), STATEMENT_MS, 'withSystem')
})

test("a report keeps its own, shorter limit, and leaves the connection's as it was", async () => {
  assert.equal(await withReport(ids.a, { timeoutMs: 4000 }, limit), 4000)
  assert.equal(await limit(reportSql), STATEMENT_MS)
})

test('a statement over its limit is stopped', async () => {
  await assert.rejects(
    withTenant(ids.a, async tx => { await tx`SET LOCAL statement_timeout = '100ms'`; await tx`SELECT pg_sleep(5)` }),
    e => e.code === '57014',
  )
})
