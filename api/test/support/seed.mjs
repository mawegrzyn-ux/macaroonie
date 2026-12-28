// Two tenants made the way the platform makes them (POST /api/platform/
// tenants: roles, nav, tiles, allergens, tax, inventory and till defaults),
// with a venue each and one person per role. Empties the database first,
// so it refuses to run unless assertTestDatabase() below passes.
import { as, ok, sql } from './app.mjs'

export const PLATFORM = 'test-platform-admin'
export const A = { owner: 'a-owner', admin: 'a-admin', operator: 'a-operator', viewer: 'a-viewer' }
export const B = { owner: 'b-owner' }

// The databases made for tests are named macaroonie_test (CI's) and
// macaroonie_test_<name> (scripts/test-env.sh, the browser harness, the
// fake-clock runner).
export const TEST_DATABASE_PREFIX = 'macaroonie_test'

/**
 * The tests empty the database they run against, so it must be one made for
 * them: its name starts with macaroonie_test, and the role is not a
 * superuser (a superuser skips row-level security even where it is forced,
 * so every tenant test would pass for the wrong reason). Throws, saying what
 * to do, before anything is changed.
 */
export async function assertTestDatabase() {
  let name = ''
  try { name = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)) } catch { name = '' }
  if (!name.startsWith(TEST_DATABASE_PREFIX)) {
    throw new Error('The API tests empty the database they run against: DATABASE_URL must name a database whose name starts with '
      + TEST_DATABASE_PREFIX + ' (got "' + name + '"). Make one of your own with: eval "$(scripts/test-env.sh <name>)" (CLAUDE.md rule 27).')
  }
  const [{ superuser }] = await sql`SELECT current_setting('is_superuser') = 'on' AS superuser`
  if (superuser) {
    throw new Error('The API tests must not run as a superuser: one skips row-level security, so the tenant tests prove nothing. '
      + 'DATABASE_URL connects as a superuser; use the maca_app role that scripts/test-env.sh and CI use (CLAUDE.md rule 27).')
  }
}

export async function resetAndSeed() {
  await assertTestDatabase()
  await sql.begin(async tx => {
    await tx`SET LOCAL client_min_messages = warning`
    await tx`TRUNCATE tenants, platform_admins, platform_secrets, platform_settings, platform_interest, backlog_items, changelog_entries, test_cases, test_list, test_runs, test_github, test_manual_runs, test_manual_due, test_estimates CASCADE`
  })
  await sql`INSERT INTO platform_admins (auth0_user_id, email, is_active) VALUES (${PLATFORM}, 'platform@test.local', true)`
  const pa = as(PLATFORM, null)
  const ids = {}
  for (const [key, name, slug] of [['a', 'Thai House', 'thai-house'], ['b', 'Other Co', 'other-co']]) {
    const res = await ok(pa.post('/api/platform/tenants', { name, slug, auto_provision: false }), 'create tenant ' + name)
    ids[key] = (res.tenant || res).id
  }
  const people = [...Object.entries(A).map(([role, sub]) => [role, sub, ids.a]), ['owner', B.owner, ids.b]]
  for (const [role, sub, tid] of people) {
    await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${tid}, ${sub + '@test.local'}, ${role}, ${sub})`
  }
  return ids
}
