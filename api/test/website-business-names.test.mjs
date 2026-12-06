// Migration 338 (docs/BUSINESS_NAMES.md, pull request 12): the group Site
// name goes. On saved data in the shapes groups had it:
//   the header's old Brand text (data.brand_text) leaves every saved header:
//     header_config, header blocks at the top of a page and inside a Columns
//     block, a location's page, extra pages, in the draft and the published
//     copy alike; a brand_text key on a block that is no header stays
//   the names leave every saved published copy: the group's site_name and
//     brand_name, each location's site_name
//   tenant_site.site_name is dropped; the Brand name and a location's own
//     Site name (website_config.site_name) stay as they are
// The Publish window shows the same changes after it as before, a row with
// nothing to change keeps its updated_at, and running the file again changes
// nothing. (The column itself was dropped when the test database was
// migrated, so here the file's DROP finds nothing; every step before it runs
// on the old shapes.)
// Then, with no column: Publish writes no names, every field on the publish
// lists is a real column, Override staging skips a name a saved copy still
// holds, and Website > Look & layout's save (the sharing picture alone)
// leaves every other field as it was (rule 13); a site_name sent by an old
// page is dropped, on its own it is nothing to save.
// Last, no Help or Docs section names tenant_site.site_name as a live column.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { TENANT_SITE_CONTENT_FIELDS, WEBSITE_CONFIG_CONTENT_FIELDS, PAGE_CONTENT_FIELDS } from '../src/services/publishSvc.js'

const MIGRATION = fs.readFileSync(new URL('../../migrations/338_website_drop_site_name.sql', import.meta.url), 'utf8')
const migrate = () => sql.begin(tx => tx.unsafe(MIGRATION))

let ids, owner, other, soho, ware, york

const header = (id, data) => ({ id, type: 'header', data })
const OLD = 'Zqd Old Words'
const HOME = [
  header('h1', { brand_text: OLD, brand_subtitle: 'Zqd sub', mobile_show_brand: false }),
  { id: 'c1', type: 'columns', data: { columns: [{ id: 'k1', blocks: [header('h2', { brand_text: OLD })] }, { id: 'k2', blocks: [] }] } },
  { id: 'r1', type: 'rich_text', data: { html: '<p>Zqd</p>', brand_text: 'Zqd keep' } },
]
const HOME_AFTER = [
  header('h1', { brand_subtitle: 'Zqd sub', mobile_show_brand: false }),
  { id: 'c1', type: 'columns', data: { columns: [{ id: 'k1', blocks: [header('h2', {})] }, { id: 'k2', blocks: [] }] } },
  { id: 'r1', type: 'rich_text', data: { html: '<p>Zqd</p>', brand_text: 'Zqd keep' } },
]

async function venue(who, name) {
  const row = await ok(who.post('/api/venues', { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), timezone: 'Europe/London' }))
  await ok(who.post('/api/website/config', { venue_id: row.id }))
  return row.id
}
const status = who => ok(who.get('/api/website/tenant-site/publish-status'))
const labels = s => s.changes.map(c => c.label).sort()
const site = async tenantId => (await sql`SELECT * FROM tenant_site WHERE tenant_id = ${tenantId}`)[0]
const columns = async table => new Set((await sql`
  SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${table}`).map(r => r.column_name))

async function everything() {
  return {
    sites: await sql`SELECT * FROM tenant_site ORDER BY tenant_id`,
    configs: await sql`SELECT * FROM website_config ORDER BY venue_id`,
    pages: await sql`SELECT * FROM website_pages ORDER BY id`,
  }
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)

  // Thai House: a Brand name, the old header Brand text everywhere a header
  // is saved, and a location with its own look and name.
  await ok(owner.patch('/api/website/tenant-site', {
    subdomain_slug: 'zqd-a', brand_name: 'Zqd Brand', header_config: { brand_text: OLD, subtitle: 'Zqd subtitle' },
  }))
  soho = await venue(owner, 'Zqd Soho')
  ware = await venue(owner, 'Zqd Ware')
  await ok(owner.patch('/api/website/config?venue_id=' + soho, { use_brand_override: true, site_name: 'Zqd Soho Kitchen' }))
  await sql`UPDATE tenant_site SET home_blocks = ${sql.json(HOME)} WHERE tenant_id = ${ids.a}`
  await sql`UPDATE website_config SET page_blocks = ${sql.json([header('h3', { brand_text: OLD })])} WHERE venue_id = ${soho}`
  await sql`
    INSERT INTO website_pages (tenant_id, venue_id, slug, title, blocks) VALUES
      (${ids.a}, NULL, 'zqd-about', 'About', ${sql.json([header('h4', { brand_text: OLD })])}),
      (${ids.a}, ${soho}, 'zqd-menu', 'Menu', ${sql.json([header('h5', { brand_text: OLD, mobile_show_brand: true })])})`
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  // A publish before pull request 2 copied the names into the published
  // copy (082's backfill did too); publishing leaves them out now.
  await sql`
    UPDATE tenant_site
       SET published_snapshot = jsonb_set(jsonb_set(jsonb_set(jsonb_set(published_snapshot,
             '{tenant_site,site_name}', '"Zqd Old Site"'),
             '{tenant_site,brand_name}', '"Zqd Snapshot Brand"'),
             ${['venue_configs', soho, 'site_name']}, '"Zqd Soho Kitchen"'),
             ${['venue_configs', ware, 'site_name']}, 'null')
     WHERE tenant_id = ${ids.a}`

  // Other Co: published with names in its copy, then a tagline waiting.
  await ok(other.patch('/api/website/tenant-site', { subdomain_slug: 'zqd-b' }))
  york = await venue(other, 'Zqd York')
  await ok(other.post('/api/website/tenant-site/publish', { accept_errors: true }))
  await sql`
    UPDATE tenant_site
       SET published_snapshot = jsonb_set(jsonb_set(jsonb_set(published_snapshot,
             '{tenant_site,site_name}', '"Zqd Other Site"'), '{tenant_site,brand_name}', 'null'),
             ${['venue_configs', york, 'site_name']}, '"Zqd York Old"')
     WHERE tenant_id = ${ids.b}`
  await ok(other.patch('/api/website/tenant-site', { tagline: 'Zqd new tagline' }))
})
after(closeApp)

test('migration 338: the header Brand text and the names leave every saved copy; the column is gone', async () => {
  const beforeA = await status(owner), beforeB = await status(other)
  assert.equal(beforeA.in_sync, true, 'the first group is published and unchanged: ' + JSON.stringify(beforeA.changes))
  assert.equal(beforeB.in_sync, false, 'the second has a tagline waiting')
  const [wareBefore] = await sql`SELECT updated_at FROM website_config WHERE venue_id = ${ware}`
  const pagesBefore = await sql`SELECT id, updated_at FROM website_pages WHERE tenant_id = ${ids.a} AND slug NOT LIKE 'zqd-%' ORDER BY id`

  await migrate()

  assert.deepEqual([...await columns('tenant_site')].filter(c => c === 'site_name'), [], 'tenant_site.site_name is gone')
  assert.ok((await columns('website_config')).has('site_name'), 'a location\'s own Site name stays')

  const a = await site(ids.a)
  assert.equal(a.brand_name, 'Zqd Brand', 'the Brand name stays')
  assert.deepEqual(a.header_config, { subtitle: 'Zqd subtitle' }, 'the header\'s Brand text goes, the rest stays')
  assert.deepEqual(a.home_blocks, HOME_AFTER, 'header blocks lose it at any depth; a block that is no header keeps its key')
  const [sohoCfg] = await sql`SELECT site_name, page_blocks FROM website_config WHERE venue_id = ${soho}`
  assert.equal(sohoCfg.site_name, 'Zqd Soho Kitchen', 'the location\'s own name stays')
  assert.deepEqual(sohoCfg.page_blocks, [header('h3', {})])
  const pages = Object.fromEntries((await sql`SELECT slug, blocks FROM website_pages WHERE slug LIKE 'zqd-%'`).map(p => [p.slug, p.blocks]))
  assert.deepEqual(pages, { 'zqd-about': [header('h4', {})], 'zqd-menu': [header('h5', { mobile_show_brand: true })] })

  const snap = a.published_snapshot
  assert.ok(!('site_name' in snap.tenant_site) && !('brand_name' in snap.tenant_site), 'no group names in the published copy: ' + Object.keys(snap.tenant_site))
  assert.deepEqual(snap.tenant_site.header_config, { subtitle: 'Zqd subtitle' })
  assert.deepEqual(snap.tenant_site.home_blocks, HOME_AFTER)
  for (const [vid, cfg] of Object.entries(snap.venue_configs)) assert.ok(!('site_name' in cfg), 'no location name in the copy: ' + vid)
  assert.deepEqual(snap.venue_configs[soho].page_blocks, [header('h3', {})])
  assert.deepEqual(snap.tenant_pages.find(p => p.slug === 'zqd-about').blocks, [header('h4', {})])
  assert.deepEqual(snap.venue_pages[soho].find(p => p.slug === 'zqd-menu').blocks, [header('h5', { mobile_show_brand: true })])
  assert.doesNotMatch(JSON.stringify(snap), /Zqd Old Words|Zqd Old Site|Zqd Snapshot Brand|Zqd Soho Kitchen/)

  const b = (await site(ids.b)).published_snapshot
  assert.ok(!('site_name' in b.tenant_site) && !('brand_name' in b.tenant_site))
  assert.ok(!('site_name' in b.venue_configs[york]))

  // The Publish window: the same changes as before, nothing made up.
  const afterA = await status(owner), afterB = await status(other)
  assert.equal(afterA.in_sync, true, JSON.stringify(afterA.changes))
  assert.deepEqual(labels(afterB), labels(beforeB), 'the second group: only what was waiting before')
  // Rows with nothing to change are not touched.
  const [wareAfter] = await sql`SELECT updated_at FROM website_config WHERE venue_id = ${ware}`
  assert.equal(+wareAfter.updated_at, +wareBefore.updated_at)
  const pagesAfter = await sql`SELECT id, updated_at FROM website_pages WHERE tenant_id = ${ids.a} AND slug NOT LIKE 'zqd-%' ORDER BY id`
  assert.deepEqual(pagesAfter.map(p => +p.updated_at), pagesBefore.map(p => +p.updated_at))

  // The names are read live: the location's own name, else the Brand name.
  assert.deepEqual((await ok(owner.get('/api/website/names?venue_id=' + soho))).website, { name: 'Zqd Soho Kitchen', source: 'location' })
  assert.deepEqual((await ok(owner.get('/api/website/names'))).website, { name: 'Zqd Brand', source: 'brand' })
})

test('migration 338: running it again changes nothing', async () => {
  const first = await everything()
  await migrate()
  assert.deepEqual(await everything(), first)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'mcrn_tmp_drop_brand_text'`
  assert.equal(n, 0, 'the helper is dropped')
})

test('without the column: Publish writes no names, the publish lists are columns, Override staging skips an old name', async () => {
  const lists = [['tenant_site', TENANT_SITE_CONTENT_FIELDS], ['website_config', WEBSITE_CONFIG_CONTENT_FIELDS], ['website_pages', PAGE_CONTENT_FIELDS]]
  for (const [table, fields] of lists) {
    const have = await columns(table)
    assert.deepEqual(fields.filter(f => !have.has(f)), [], table + ': every field Override staging writes back is a column')
  }
  for (const [, fields] of lists) assert.ok(!fields.includes('site_name') && !fields.includes('brand_name'), 'names are on no publish list')

  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const snap = (await site(ids.a)).published_snapshot
  assert.ok(!('site_name' in snap.tenant_site) && !('brand_name' in snap.tenant_site))
  for (const cfg of Object.values(snap.venue_configs)) assert.ok(!('site_name' in cfg))

  // A saved copy that still names the dropped column (one restored from
  // before 338): Override staging skips it rather than failing on it.
  await sql`
    UPDATE tenant_site
       SET published_snapshot = jsonb_set(jsonb_set(jsonb_set(published_snapshot,
             '{tenant_site,site_name}', '"Zqd Old Site"'), '{tenant_site,brand_name}', '"Zqd Snapshot Brand"'),
             ${['venue_configs', soho, 'site_name']}, '"Zqd Snapshot Soho"')
     WHERE tenant_id = ${ids.a}`
  await ok(owner.patch('/api/website/tenant-site', { tagline: 'Zqd draft tagline' }))
  assert.equal((await status(owner)).in_sync, false)
  await ok(owner.post('/api/website/tenant-site/override-staging', {}))
  const a = await site(ids.a)
  assert.equal(a.tagline, null, 'the draft is back to what is published')
  assert.equal(a.brand_name, 'Zqd Brand', 'the Brand name is not written back from the copy')
  assert.ok(!('site_name' in a))
  const [cfg] = await sql`SELECT site_name FROM website_config WHERE venue_id = ${soho}`
  assert.equal(cfg.site_name, 'Zqd Soho Kitchen', 'nor a location\'s name')
  assert.equal((await status(owner)).in_sync, true)
})

test('Website > Look & layout saves the sharing picture alone and leaves every other field as it was', async () => {
  const was = await site(ids.a)
  const saved = await ok(owner.patch('/api/website/brand-defaults', { og_image_url: '/uploads/zqd-share.png' }), 'the card\'s save')
  assert.equal(saved.og_image_url, '/uploads/zqd-share.png')
  assert.ok(!('site_name' in saved), 'no group Site name in the answer')
  const now = await site(ids.a)
  const changed = Object.keys(now).filter(k => JSON.stringify(now[k]) !== JSON.stringify(was[k])).sort()
  assert.deepEqual(changed, ['og_image_url', 'updated_at'], 'only the picture (and the time) changed')

  // A page from before still sends the group Site name: it is dropped, and
  // the rest saves.
  const old = await ok(owner.patch('/api/website/brand-defaults', { site_name: 'Zqd Typed', og_image_url: '/uploads/zqd-two.png' }))
  assert.equal(old.og_image_url, '/uploads/zqd-two.png')
  assert.ok(!('site_name' in old))
  for (const url of ['/api/website/brand-defaults', '/api/website/tenant-site']) {
    const res = await owner.patch(url, { site_name: 'Zqd Typed' })
    assert.equal(res.status, 400, url + ': a group Site name alone is nothing to save')
  }
  assert.ok(!('site_name' in await ok(owner.get('/api/website/tenant-site'))))
  assert.doesNotMatch(JSON.stringify(await site(ids.a)), /Zqd Typed/)

  // A location's own Site name still saves, and is read live.
  await ok(owner.patch('/api/website/config?venue_id=' + soho, { site_name: 'Zqd Soho Two' }))
  assert.deepEqual((await ok(owner.get('/api/website/names?venue_id=' + soho))).website, { name: 'Zqd Soho Two', source: 'location' })
})

test('every Help and Docs section that names tenant_site.site_name says migration 338 dropped it', () => {
  // A section that names the column as if it were live leads a reader to
  // write SQL against a column that is gone (review of pull request 12: the
  // Web ordering Docs said it was "never read here").
  const dirs = ['../../admin/src/pages/help/', '../../admin/src/pages/docs/'].map(d => new URL(d, import.meta.url))
  let seen = 0
  for (const dir of dirs) {
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.jsx'))) {
      const text = fs.readFileSync(new URL(file, dir), 'utf8').replace(/\s+/g, ' ')
      for (let at = text.indexOf('tenant_site.site_name'); at !== -1; at = text.indexOf('tenant_site.site_name', at + 1)) {
        seen++
        const near = text.slice(Math.max(0, at - 300), at + 300)
        assert.match(near, /\b338\b|pull request 12/, file + ' names tenant_site.site_name without saying it was dropped: ...' + text.slice(Math.max(0, at - 120), at + 120) + '...')
      }
    }
  }
  assert.ok(seen > 0, 'the Docs still explain the dropped column somewhere')
})
