// Migrations see the rows of a practice location (docs/PRACTICE_LOCATION.md):
// the database hides them from everything that doesn't ask, so a migration that
// changed a venue's rows left them as they were. The runner asks; and 432 turns
// the practice floor plans that 430 missed, run here by the runner itself.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { atPractice, PRACTICE_HEADER } from '../src/config/venueLimit.js'
import { withTenant } from '../src/config/db.js'
import { checkPlan } from '../../shared/scene/plan.js'
import { SAMPLE_PLAN } from '../../shared/scene/plans/sample.js'

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// A plan as they were saved before levels (format 1).
const OLD = {
  format: 1, name: 'Before levels', accent: 0xb8452f, high: 3.2, view: [0, 0, 6000, 5000],
  rooms: [{ id: 'hall', floor: 'stone', outline: [[0, 0], [6000, 0], [6000, 5000], [0, 5000]] }],
  walls: [{ id: 'north', line: [[0, 0], [3000, 0], [6000, 0]], z: [0, 3000], finish: 'cream' }],
  items: [{ id: 'till-1', kind: 'till', name: 'Till 1', spot: [2600, 2200], size: [800, 540], z: [950, 1380], faces: 'north', solid: false }],
  spots: { door: [3600, 4800], collect: [4950, 4200], collectLook: [1, 0], tillStaff: 1, wait: [[4300, 3400]], cooks: [] },
}
let ids, owner, real, copy
const everywhere = fn => atPractice('both', 'a test looks at each world', () => withTenant(ids.a, fn))
const plans = () => everywhere(async tx => Object.fromEntries((await tx`SELECT venue_id, plan FROM scene_plans WHERE tenant_id = ${ids.a}`).map(r => [r.venue_id, r.plan])))
const run = () => {
  const out = spawnSync(process.execPath, ['scripts/migrate.js'], { cwd: API, env: process.env, encoding: 'utf8', timeout: 60_000 })
  assert.equal(out.status, 0, out.stdout + out.stderr)
  return out.stdout
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  real = (await ok(owner.post('/api/venues', { name: 'Riverside', slug: 'riverside-mp', timezone: 'Europe/London' }))).id
  await ok(owner.put(`/api/scene/venues/${real}/plan`, { plan: SAMPLE_PLAN }))
  copy = (await ok(owner.post('/api/practice-location', { copy: real }))).id
})
after(closeApp)

test('a practice location\'s floor plan from before levels is turned as a real one is, and opens', async () => {
  await everywhere(async tx => {
    await tx`UPDATE scene_plans SET plan = ${tx.json(OLD)} WHERE tenant_id = ${ids.a}`
    await tx`DELETE FROM scene_plan_versions WHERE tenant_id = ${ids.a}`
    for (const v of [real, copy]) await tx`INSERT INTO scene_plan_versions (tenant_id, venue_id, plan, saved_at) VALUES (${ids.a}, ${v}, ${tx.json(OLD)}, now())`
  })
  await sql`DELETE FROM schema_migrations WHERE version = '432_scene_practice_plans'`
  assert.match(run(), /applied {2}432_scene_practice_plans\.sql/)

  const now = await plans()
  assert.deepEqual(Object.keys(now).sort(), [real, copy].sort())
  for (const v of [real, copy]) {
    assert.equal(checkPlan(now[v]), null, v === copy ? 'the practice copy\'s' : 'the real one\'s')
    assert.deepEqual(now[v].levels, [{ id: 'ground', name: 'Ground floor', up: 0, high: 3200 }])
    assert.deepEqual(now[v].walls[0].line, [[0, 0], [3000, 0]])
    assert.deepEqual(now[v].spots.door, [3600, 4800, 'ground'])
  }
  const kept = await everywhere(tx => tx`SELECT venue_id, plan FROM scene_plan_versions WHERE tenant_id = ${ids.a}`)
  assert.equal(kept.length, 2)
  for (const k of kept) assert.equal(checkPlan(k.plan), null)

  const seen = await ok(owner.get(`/api/scene/venues/${copy}/plan`, undefined, { [PRACTICE_HEADER]: copy }))
  assert.deepEqual(seen.plan, now[copy])
})

test('a plan that has its levels is left as it is', async () => {
  await ok(owner.put(`/api/scene/venues/${copy}/plan`, { plan: SAMPLE_PLAN }, { [PRACTICE_HEADER]: copy }))
  const before = await plans()
  await sql`DELETE FROM schema_migrations WHERE version = '432_scene_practice_plans'`
  run()
  assert.deepEqual(await plans(), before)
})
