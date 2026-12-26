// api/eval/copy.mjs — one filled tenant kept aside, and put back for each trial.
//
// Filling a tenant through the API takes about ten seconds, and an evaluation
// run has over a hundred trials. So harness.mjs fills one, keepCopy() copies
// every table's rows, and putBack() empties the database and writes them in
// again, exactly as they were. The rows keep their ids, where a tenant filled
// again gets new ones, so two things a new tenant never met are dealt with
// here: work a trial left running (quiet()) and what the API remembers by id
// (forget()).
//
// The copy is in temporary tables of one connection of its own: nothing is
// left in the database when the run ends, however it ends.

import postgres from 'postgres'
import { onClose } from '../test/support/app.mjs'
import { assertTestDatabase } from '../test/support/seed.mjs'
import { forgetReportResults } from '../src/reports/run.js'
import { forgetScreen } from '../src/services/screenAuth.js'
import { forgetAgent } from '../src/services/remoteSvc.js'
import { forgetDevice } from '../src/routes/posApi.js'

// Rows are dated from when they were made (a booking later today, a check an
// hour ago), so a copy is good for this long, and never past the turn of an
// hour: every venue's midnight and every trading day starts on one.
const GOOD_FOR_MS = 10 * 60_000
const HOUR_MS = 3600_000

let db = null
let copy = null   // { made, at, putBack: SQL text }

function connection() {
  if (db) return db
  // One connection, never recycled: the temporary tables go with it.
  db = postgres(process.env.DATABASE_URL, {
    max: 1, idle_timeout: null, max_lifetime: null, onnotice() {},
    connection: { 'app.bypass_rls': 'on' },
  })
  onClose(() => { const was = db; db = null; copy = null; return was?.end({ timeout: 2 }) })
  return db
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Waits until nothing else is at work in the database: a trial's reply can
 *  come before all it started has finished (a rule fired, an order settled). */
async function quiet(c, { within = 15_000 } = {}) {
  const until = Date.now() + within
  let calm = 0
  while (calm < 3) {
    const [busy] = await c`
      SELECT state, left(query, 200) AS query FROM pg_stat_activity
       WHERE datname = current_database() AND backend_type = 'client backend'
         AND pid <> pg_backend_pid() AND state <> 'idle' LIMIT 1`
    calm = busy ? 0 : calm + 1
    if (busy && Date.now() > until) throw new Error('The database is still busy, so the copy can\'t be used: ' + busy.state + ', ' + busy.query)
    await pause(10)
  }
}

/** What the API keeps in memory by id for a while: a new tenant's ids are never in it, a copy's can be. */
async function forget(c) {
  forgetReportResults()
  for (const [table, drop] of [['pos_devices', forgetDevice], ['screens', forgetScreen], ['remote_agents', forgetAgent]]) {
    for (const r of await c`SELECT id FROM ${c('public.' + table)}`) drop(r.id)
  }
}

/** Copies the database as it stands. `made` is what the caller needs to use it
 *  again (plain data: ids). Resolves to when the copy was made. */
export async function keepCopy(made) {
  await assertTestDatabase()
  const c = connection()
  copy = null
  await quiet(c)
  const tables = (await c`
    SELECT c.relname AS name,
           EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal AND (t.tgtype & 4) = 4) AS on_insert,
           EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname
                    AND p.cmd IN ('ALL', 'INSERT') AND p.policyname NOT LIKE 'venue_limit%' AND p.policyname NOT LIKE 'practice_%' AND COALESCE(p.with_check, p.qual) !~ 'app.bypass_rls') AS by_parent
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
       AND c.relname <> 'schema_migrations'
     ORDER BY 1`)
  const named = t => 'public."' + t.name + '"'
  const at = Date.now()
  const full = new Set((await c.unsafe(tables.map(t => `SELECT '${t.name}' AS name WHERE EXISTS (SELECT 1 FROM ${named(t)})`).join(' UNION ALL '))).map(r => r.name))
  const kept = tables.filter(t => full.has(t.name)).map((t, i) => ({ ...t, as: 'pg_temp.kept_' + i }))
  await c.begin('isolation level repeatable read', tx => tx.unsafe(
    kept.map(t => `DROP TABLE IF EXISTS ${t.as}; CREATE TEMP TABLE ${t.as.slice('pg_temp.'.length)} AS SELECT * FROM ${named(t)};`).join('\n')))
  // The rows are as the triggers left them, so the triggers stay off while
  // they go back. The rows go in with one INSERT statement: foreign keys are
  // checked when a statement ends, so tables that point at each other need no
  // order. A table whose security rule reads its parent's row (rather than
  // letting system mode through) can only be written once that row is there.
  // (venue_limit, migration 416, asks nothing here: no person is being served; nor do the
  // practice location's rules, migration 423: no trial has one.)
  const triggers = kept.filter(t => t.on_insert)
  const turn = how => triggers.map(t => `ALTER TABLE ${named(t)} ${how} TRIGGER USER;`).join('\n')
  const insert = rows => (rows.length
    ? `WITH ${rows.map((t, i) => `i${i} AS (INSERT INTO ${named(t)} SELECT * FROM ${t.as})`).join(',\n')} SELECT 1;`
    : '')
  copy = {
    made: structuredClone(made), at,
    putBack: [
      `TRUNCATE ${tables.map(named).join(', ')};`,
      turn('DISABLE'),
      insert(kept.filter(t => !t.by_parent)),
      insert(kept.filter(t => t.by_parent)),
      turn('ENABLE'),
    ].join('\n'),
  }
  return at
}

/** Puts the copy back and resolves to its `made`, or to null when there is
 *  none that can still be used (the caller fills a tenant and keeps it). */
export async function putBack({ now = Date.now() } = {}) {
  if (!copy) return null
  if (now - copy.at > GOOD_FOR_MS || now < copy.at || Math.floor(now / HOUR_MS) !== Math.floor(copy.at / HOUR_MS)) return null
  await assertTestDatabase()
  const c = connection()
  await quiet(c)
  await c.begin(tx => tx.unsafe(copy.putBack))
  await forget(c)
  return structuredClone(copy.made)
}
