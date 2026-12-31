// src/config/db.js
//
// postgres.js client.
// Every request that touches tenant data must call db.withTenant(tenantId, fn)
// which wraps the work in a transaction with SET LOCAL app.tenant_id = '...'
// so RLS policies fire correctly on every query.

import postgres from 'postgres'
import { env } from './env.js'
import { currentLimit, limitTransaction, guardSystemMode, leftOutNow, practiceNow } from './venueLimit.js'

/**
 * The longest one statement of the API or its jobs may take, in ms: five
 * minutes, far over any real one. Postgres goes on with a statement when the
 * page, the request and even the API process that asked for it are gone, so
 * without a limit one that never ends uses a processor and the disk until
 * someone stops it by hand (30 Dec 2026: 20 hours, 23 GB; outstanding 838).
 * A connection setting: a statement that needs more says so in its own
 * transaction (SET LOCAL statement_timeout), as reports set theirs lower.
 */
export const STATEMENT_MS = 5 * 60_000

export const sql = postgres(env.DATABASE_URL, {
  max:         20,
  idle_timeout: 30,
  connection:  { statement_timeout: STATEMENT_MS },
  // transform: postgres.camel  ← enable if you want snake_case → camelCase auto-mapping
})

/**
 * Run `fn(tx)` inside a transaction with tenant RLS context set.
 * Use this for every query that involves tenant-scoped tables.
 *
 * @example
 * const rows = await withTenant(tenantId, tx =>
 *   tx`SELECT * FROM venues WHERE id = ${venueId}`
 * )
 */
export async function withTenant(tenantId, fn) {
  if (!tenantId) {
    const err = new Error('No tenant selected')
    err.statusCode = 400
    throw err
  }
  // Someone limited to certain venues: their rows only (docs/VENUE_ACCESS.md).
  const limit = currentLimit()
  const practice = practiceNow()
  const leftOut = leftOutNow()
  return sql.begin(async tx => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`
    await limitTransaction(tx, limit, practice, leftOut)
    return fn(tx)
  })
}

/**
 * System mode (migration 176). Every table with a tenant_id forces RLS, so a
 * query sees only the rows of the transaction's tenant (withTenant()); on the
 * bare `sql` pool it sees none of them and can't write them. systemSql is a
 * second, small pool whose connections start in system mode
 * (app.bypass_rls = 'on', a connection startup parameter: no pooler sits in
 * front of Postgres; with a transaction-mode pooler this would have to become
 * a SET LOCAL per transaction). Only for work that crosses tenants on
 * purpose: finding the tenant from a token, slug, device or id; background
 * jobs and sweeps; the platform pages. Anything that knows its tenant uses
 * withTenant(), and a system query still filters tenant_id where it can.
 */
const systemPool = postgres(env.DATABASE_URL, {
  max:          5,
  idle_timeout: 30,
  connection:   { 'app.bypass_rls': 'on', statement_timeout: STATEMENT_MS },
})
// While someone limited to certain venues is served, system mode is refused
// unless the code says why: asSystem() in config/venueLimit.js.
const OPENS = new Set(['begin', 'unsafe', 'file', 'reserve'])
export const systemSql = new Proxy(systemPool, {
  apply(target, self, args) {
    guardSystemMode()
    return Reflect.apply(target, self, args)
  },
  get(target, key) {
    const v = Reflect.get(target, key)
    if (!OPENS.has(key)) return v
    return (...args) => { guardSystemMode(); return v.apply(target, args) }
  },
})

/**
 * The report builder's own small pool (docs/REPORTS.md 7.2), so a heavy
 * report can't use up the connections the tills and bookings need.
 * withReport() runs `fn(tx)` as the tenant in a read-only transaction that
 * sees one snapshot (a report's queries agree with each other), with a time
 * limit on every statement. Nothing but the report engine uses it.
 *
 * `before(tx)`, when given, runs first in the same transaction before it is
 * made read only: the engine's own code fills the temporary tables of rows
 * worked out in code for the run (reports/work/). Its answer goes to
 * `fn(tx, ready)`. Statements made from a person's report never run in that
 * window: `fn` only starts once the transaction is read only, and a
 * temporary table can't be made after that.
 */
export const reportSql = postgres(env.DATABASE_URL, {
  max:          env.REPORT_POOL_SIZE,
  idle_timeout: 30,
  connection:   { statement_timeout: STATEMENT_MS },
})

export async function withReport(tenantId, { timeoutMs = 20000, before = null } = {}, fn) {
  if (!tenantId) {
    const err = new Error('No tenant selected')
    err.statusCode = 400
    throw err
  }
  const limit = currentLimit()
  const practice = practiceNow()
  const leftOut = leftOutNow()
  const mode = before ? 'isolation level repeatable read' : 'isolation level repeatable read read only'
  return reportSql.begin(mode, async tx => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`
    await limitTransaction(tx, limit, practice, leftOut)
    await tx`SELECT set_config('statement_timeout', ${String(Math.max(1000, Math.round(timeoutMs)))}, true)`
    if (!before) return fn(tx)
    const ready = await before(tx)
    await tx`SET TRANSACTION READ ONLY`
    return fn(tx, ready)
  })
}

/**
 * Run `fn(tx)` in a system-mode transaction (see systemSql). At a practice
 * location, or in both worlds, as atPractice() says (docs/PRACTICE_LOCATION.md);
 * systemSql by itself never sees one.
 */
export async function withSystem(fn) {
  const practice = practiceNow()
  if (practice === null) return systemSql.begin(fn)
  return systemSql.begin(async tx => {
    await limitTransaction(tx, null, practice, [])
    return fn(tx)
  })
}

/**
 * One statement in a tenant's transaction, as a tagged template:
 *   const [v] = await tenantSql(tenantId)`SELECT ... FROM venues WHERE id = ${id}`
 * Same as withTenant(tenantId, tx => tx`...`). Fragments made with `sql`
 * can go inside it.
 */
export function tenantSql(tenantId) {
  return (strings, ...values) => withTenant(tenantId, tx => tx(strings, ...values))
}
