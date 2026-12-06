// Migration 337 (docs/BUSINESS_NAMES.md): the group's names before the
// names rule, in the shapes real groups had them, and what the migration
// makes of them, on the draft and on the published copy alike:
//   Site name and Brand name different (the Wingstop case): Site name wins
//   Site name only: copied into Brand name
//   location names copied from the group's Site, Brand or Account name
//     (with spaces round them): cleared; a location's own name, and one that
//     differs only in letter case (typed on purpose): kept
//   a location name copied from the group's PUBLISHED Site name only: cleared
//   header Brand text, in the draft and the published copy: cleared
//   blank names: NULL
// The Publish window shows the same changes after it as before, and running
// the file again changes nothing.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'

const MIGRATION = fs.readFileSync(new URL('../../migrations/337_website_business_names.sql', import.meta.url), 'utf8')
const migrate = () => sql.begin(tx => tx.unsafe(MIGRATION))

let ids, owner, other, third, cId
const v = {}

async function venue(who, key, name) {
  const row = await ok(who.post('/api/venues', { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), timezone: 'Europe/London' }))
  await ok(who.post('/api/website/config', { venue_id: row.id }))
  v[key] = row.id
}
const status = who => ok(who.get('/api/website/tenant-site/publish-status'))
const labels = s => s.changes.map(c => c.label).sort()

async function names() {
  const sites = await sql`
    SELECT t.slug, ts.brand_name, ts.site_name, ts.header_config, ts.published_snapshot->'tenant_site' AS snap
      FROM tenant_site ts JOIN tenants t ON t.id = ts.tenant_id ORDER BY t.slug`
  const locations = await sql`SELECT venue_id::text, site_name FROM website_config ORDER BY venue_id`
  const snaps = await sql`SELECT tenant_id, published_snapshot->'venue_configs' AS vc FROM tenant_site ORDER BY tenant_id`
  return { sites, locations, snaps }
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  // A third group, for a Brand name with no Site name and a blank Site name.
  const made = await ok(as(PLATFORM, null).post('/api/platform/tenants', { name: 'Zqm Third', slug: 'zqm-third', auto_provision: false }))
  cId = (made.tenant || made).id
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${cId}, 'zqm-third@test.local', 'owner', 'zqm-third')`
  third = as('zqm-third', cId)

  // Thai House (account name): Site name "Zqm One Thai", Brand name "Wingstop".
  await ok(owner.patch('/api/website/tenant-site', {
    subdomain_slug: 'zqm-a', header_config: { brand_text: 'Zqm Header Words', subtitle: 'Zqm subtitle' },
  }))
  for (const [k, name] of [['siteCopy', 'Zqm Ware'], ['brandCopy', 'Zqm Hertford'], ['accountCopy', 'Zqm Hitchin'], ['own', 'Zqm Soho'], ['blank', 'Zqm Leeds'], ['caseOnly', 'Zqm Bury']]) {
    await venue(owner, k, name)
  }
  await sql`UPDATE tenant_site SET site_name = 'Zqm One Thai', brand_name = 'Wingstop' WHERE tenant_id = ${ids.a}`
  for (const [k, name] of [['siteCopy', ' Zqm One Thai '], ['brandCopy', 'Wingstop'], ['accountCopy', '\tThai House\n'], ['own', 'Zqm One Thai Soho'], ['blank', '   '], ['caseOnly', 'ZQM ONE THAI']]) {
    await sql`UPDATE website_config SET site_name = ${name} WHERE venue_id = ${v[k]}`
  }
  await sql`UPDATE website_config SET use_brand_override = true WHERE venue_id IN (${v.own}, ${v.caseOnly})`

  // Other Co: Site name only, a blank Brand name; published, then the draft's
  // Site name and tagline changed, with a location named after the published
  // Site name.
  await ok(other.patch('/api/website/tenant-site', { subdomain_slug: 'zqm-b' }))
  await venue(other, 'oldCopy', 'Zqm York')
  await sql`UPDATE tenant_site SET site_name = 'Zqm Old Site', brand_name = '  ' WHERE tenant_id = ${ids.b}`

  // Zqm Third: a Brand name, a blank Site name, never published.
  await ok(third.patch('/api/website/tenant-site', { subdomain_slug: 'zqm-c' }))
  await sql`UPDATE tenant_site SET site_name = '', brand_name = 'Zqm Brand Only' WHERE tenant_id = ${cId}`

  await ok(owner.post('/api/website/tenant-site/publish', {}))
  await ok(other.post('/api/website/tenant-site/publish', {}))
  // A publish before pull request 2 copied the names into the published
  // copy; publishing leaves them out now (names are read live).
  await sql`
    UPDATE tenant_site ts
       SET published_snapshot = jsonb_set(jsonb_set(jsonb_set(ts.published_snapshot,
             '{tenant_site,brand_name}', COALESCE(to_jsonb(ts.brand_name), 'null'::jsonb)),
             '{tenant_site,site_name}', COALESCE(to_jsonb(ts.site_name), 'null'::jsonb)),
             '{venue_configs}', (SELECT COALESCE(jsonb_object_agg(e.k, e.v || jsonb_build_object('site_name', wc.site_name)), '{}'::jsonb)
                                   FROM jsonb_each(ts.published_snapshot->'venue_configs') AS e(k, v)
                                   LEFT JOIN website_config wc ON wc.venue_id::text = e.k))
     WHERE ts.tenant_id IN (${ids.a}, ${ids.b})`
  await sql`UPDATE tenant_site SET site_name = 'Zqm Other Site', tagline = 'Zqm new tagline' WHERE tenant_id = ${ids.b}`
  await sql`UPDATE website_config SET site_name = ' Zqm Old Site' WHERE venue_id = ${v.oldCopy}`
})
after(closeApp)

test('migration 337: the old shapes become one Brand name, copied location names clear, the header text goes', async () => {
  const beforeA = await status(owner), beforeB = await status(other)
  assert.equal(beforeA.in_sync, true, 'the first group is published and unchanged: ' + JSON.stringify(beforeA.changes))
  assert.equal(beforeB.in_sync, false, 'the second has a tagline waiting')
  assert.ok(!JSON.stringify(beforeB.changes).match(/site_name|brand_name/), 'names are read live, never compared: ' + JSON.stringify(beforeB.changes))

  await migrate()

  const [a] = await sql`SELECT brand_name, site_name, header_config, published_snapshot FROM tenant_site WHERE tenant_id = ${ids.a}`
  assert.equal(a.brand_name, 'Zqm One Thai', 'Site name wins over a different Brand name (decision 9)')
  assert.equal(a.site_name, 'Zqm One Thai', 'the group Site name stays until pull request 12')
  assert.deepEqual(a.header_config, { subtitle: 'Zqm subtitle' }, 'the header\'s Brand text goes, the rest stays')
  assert.equal(a.published_snapshot.tenant_site.brand_name, 'Zqm One Thai', 'the published copy too')
  assert.deepEqual(a.published_snapshot.tenant_site.header_config, { subtitle: 'Zqm subtitle' })

  const location = async id => (await sql`SELECT site_name FROM website_config WHERE venue_id = ${id}`)[0].site_name
  assert.equal(await location(v.siteCopy), null, 'a copy of the Site name, with spaces round it')
  assert.equal(await location(v.brandCopy), null, 'a copy of the old Brand name')
  assert.equal(await location(v.accountCopy), null, 'a copy of the Account name')
  assert.equal(await location(v.blank), null, 'blank')
  assert.equal(await location(v.own), 'Zqm One Thai Soho', 'a name of its own stays')
  assert.equal(await location(v.caseOnly), 'ZQM ONE THAI', 'only the letter case differs: typed on purpose, it stays')
  const pubVc = a.published_snapshot.venue_configs
  assert.deepEqual([pubVc[v.siteCopy].site_name, pubVc[v.brandCopy].site_name, pubVc[v.accountCopy].site_name, pubVc[v.blank].site_name, pubVc[v.own].site_name, pubVc[v.caseOnly].site_name],
    [null, null, null, null, 'Zqm One Thai Soho', 'ZQM ONE THAI'], 'the published copy\'s locations alike')

  const [b] = await sql`SELECT brand_name, site_name, published_snapshot FROM tenant_site WHERE tenant_id = ${ids.b}`
  assert.equal(b.brand_name, 'Zqm Other Site', 'Site name only: copied into the blank Brand name')
  assert.equal(b.published_snapshot.tenant_site.brand_name, 'Zqm Old Site', 'the published copy takes its own Site name')
  assert.equal(await location(v.oldCopy), null, 'a copy of the published Site name')

  const [c] = await sql`SELECT brand_name, site_name FROM tenant_site WHERE tenant_id = ${cId}`
  assert.deepEqual({ ...c }, { brand_name: 'Zqm Brand Only', site_name: null }, 'no Site name: the Brand name stays; blank Site name: NULL')

  // The Publish window: the same changes as before, nothing made up.
  const afterA = await status(owner), afterB = await status(other)
  assert.equal(afterA.in_sync, true, JSON.stringify(afterA.changes))
  assert.deepEqual(labels(afterB), labels(beforeB), 'the second group: only what was waiting before')
})

test('migration 337: running it again changes nothing', async () => {
  const first = await names()
  await migrate()
  assert.deepEqual(await names(), first)
  const [{ forced }] = await sql`SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname = 'tenant_business_details'`
  assert.equal(forced, true, 'row-level security forced on the new table')
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'mcrn_tmp_name'`
  assert.equal(n, 0, 'the helper is dropped')
})
