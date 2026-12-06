// Migration 338 (docs/BUSINESS_NAMES.md, pull request 12): the group Site
// name went (tenant_site.site_name dropped; the Brand name and a location's
// own Site name, website_config.site_name, stay). The replay of the file over
// saved data in the old shapes was retired when migration 340 moved the
// published copies into website_publishes (website S3 part 2): the file's
// steps name tenant_site.published_snapshot, which is gone.
// With no column: Publish writes no names, every field on the publish lists
// is a real column, Copy to staging (publish history) skips a name a saved
// copy still holds, and Website > Look & layout's save (the sharing picture
// alone) leaves every other field as it was (rule 13); a site_name sent by an
// old page is dropped, on its own it is nothing to save.
// Last, no Help or Docs section names tenant_site.site_name as a live column.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { TENANT_SITE_CONTENT_FIELDS, WEBSITE_CONFIG_CONTENT_FIELDS, PAGE_CONTENT_FIELDS } from '../src/services/publishSvc.js'

let ids, owner, soho

async function venue(who, name) {
  const row = await ok(who.post('/api/venues', { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), timezone: 'Europe/London' }))
  await ok(who.post('/api/website/config', { venue_id: row.id }))
  return row.id
}
const status = who => ok(who.get('/api/website/tenant-site/publish-status'))
const site = async tenantId => (await sql`SELECT * FROM tenant_site WHERE tenant_id = ${tenantId}`)[0]
// The live copy: the History row the live site serves (migration 340).
const live = async tenantId => (await sql`
  SELECT wp.id, wp.snapshot FROM tenant_site s JOIN website_publishes wp ON wp.id = s.live_publish_id AND wp.tenant_id = s.tenant_id
   WHERE s.tenant_id = ${tenantId}`)[0]
const columns = async table => new Set((await sql`
  SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${table}`).map(r => r.column_name))

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  // Thai House: a Brand name, and a location with its own look and name.
  await ok(owner.patch('/api/website/tenant-site', { subdomain_slug: 'zqd-a', brand_name: 'Zqd Brand', header_config: { subtitle: 'Zqd subtitle' } }))
  soho = await venue(owner, 'Zqd Soho')
  await venue(owner, 'Zqd Ware')
  await ok(owner.patch('/api/website/config?venue_id=' + soho, { use_brand_override: true, site_name: 'Zqd Soho Kitchen' }))
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
})
after(closeApp)

test('without the column: Publish writes no names, the publish lists are columns, Copy to staging skips an old name', async () => {
  const lists = [['tenant_site', TENANT_SITE_CONTENT_FIELDS], ['website_config', WEBSITE_CONFIG_CONTENT_FIELDS], ['website_pages', PAGE_CONTENT_FIELDS]]
  for (const [table, fields] of lists) {
    const have = await columns(table)
    assert.deepEqual(fields.filter(f => !have.has(f)), [], table + ': every field a restore writes back is a column')
  }
  for (const [, fields] of lists) assert.ok(!fields.includes('site_name') && !fields.includes('brand_name'), 'names are on no publish list')

  await ok(owner.patch('/api/website/tenant-site', { tagline: 'Zqd published tagline' }))
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const { id, snapshot: snap } = await live(ids.a)
  assert.ok(!('site_name' in snap.tenant_site) && !('brand_name' in snap.tenant_site))
  for (const cfg of Object.values(snap.venue_configs)) assert.ok(!('site_name' in cfg))

  // A saved copy that still names the dropped column (one saved before
  // 338): Copy to staging skips it rather than failing on it, the brand
  // and theme brought back too.
  await sql`
    UPDATE website_publishes
       SET snapshot = jsonb_set(jsonb_set(jsonb_set(snapshot,
             '{tenant_site,site_name}', '"Zqd Old Site"'), '{tenant_site,brand_name}', '"Zqd Snapshot Brand"'),
             ${['venue_configs', soho, 'site_name']}, '"Zqd Snapshot Soho"')
     WHERE id = ${id}`
  await ok(owner.patch('/api/website/tenant-site', { tagline: 'Zqd draft tagline' }))
  assert.equal((await status(owner)).in_sync, false)
  await ok(owner.post('/api/website/tenant-site/publishes/' + id + '/restore', { brand: true }))
  const a = await site(ids.a)
  assert.equal(a.tagline, 'Zqd published tagline', 'the draft is back to what is published')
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
