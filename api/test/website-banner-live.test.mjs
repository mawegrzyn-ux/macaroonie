// Website S3 part 1 (docs/WEBSITE_BUILDER.md, Publishing):
//   the emergency banner is read live from tenant_site (siteBanner() in
//     shared/siteConfig.js, bundle.banner): a banner saved after the last
//     publish shows at once on every page of the live site (home, the
//     locations index, both location pages, ordering, gift vouchers, loyalty,
//     an extra page), on its custom domain, on staging and in the JSON site
//     API, and goes at once when switched off; it is never waiting to publish,
//     and a publish copies none of it
//   a published copy that still holds an old banner never shows it, and
//     Override staging never writes it back over the live banner
//   migration 339 takes the banner out of every saved copy, keeps the rest
//     of each copy, leaves a row with nothing to change (and its updated_at)
//     alone, and changes nothing when run again; its list is SITE_BANNER_FIELDS
//   analytics (GA4, the Meta pixel) run on every page of the live site and its
//     custom domain, never on staging, where the cookie banner stays; a
//     location's own analytics columns are never drawn; no template but
//     head.eta writes tracking code
// Nothing here reads the clock.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { TENANT_SITE_CONTENT_FIELDS } from '../src/services/publishSvc.js'
import { SITE_BANNER_FIELDS } from '../../shared/siteConfig.js'

const MIGRATION = fs.readFileSync(new URL('../../migrations/339_website_banner_live.sql', import.meta.url), 'utf8')
const migrate = () => sql.begin(tx => tx.unsafe(MIGRATION))

const LIVE = 'zqx-site.' + env.PUBLIC_ROOT_DOMAIN
const STAGING = 'staging-zqx-site.' + env.PUBLIC_ROOT_DOMAIN
const DOMAIN = 'zqb-banner.example'
const GA = 'G-ZQXLIVE1', PIXEL = '7770001234'
const TRACKING = /googletagmanager|gtag\(|dataLayer|fbq\(|fbevents|facebook\.com\/tr/

let ids, owner, other

async function page(url, host = LIVE) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, host } })
  return { status: res.statusCode, body: res.body, headers: res.headers }
}
const publish = (who = owner) => ok(who.post('/api/website/tenant-site/publish', { accept_errors: true }))
const status = () => ok(owner.get('/api/website/tenant-site/publish-status'))
const saveBanner = body => ok(owner.patch('/api/website/tenant-site', body))
const snapshotSite = async tenantId => (await sql`SELECT published_snapshot -> 'tenant_site' AS ts FROM tenant_site WHERE tenant_id = ${tenantId}`)[0].ts
const bannerKeys = part => Object.keys(part || {}).filter(k => SITE_BANNER_FIELDS.includes(k))
const withoutBanner = part => Object.fromEntries(Object.entries(part || {}).filter(([k]) => !SITE_BANNER_FIELDS.includes(k)))

// Every page of the site a guest can open that draws the shared head.
const PAGES = [
  '/', '/locations', '/locations/zqx-ware', '/locations/zqx-hertford', '/menu', '/locations/zqx-ware/menu',
  '/p/zqx-about', '/locations/zqx-ware/p/zqb-news', '/order', '/locations/zqx-ware/order',
  '/order/status/00000000-0000-4000-8000-000000000000', '/loyalty', '/vouchers',
]

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  const ware = filled.ids.venue
  await ok(owner.patch('/api/website/tenant-site', {
    is_published: true, ga4_measurement_id: GA, fb_pixel_id: PIXEL, cookies_banner_enabled: true,
    banner_enabled: false, banner_text: null,
  }))
  // A location page of its own, and the location's own analytics columns
  // (website_config, migration 027), which no page reads.
  await ok(owner.post('/api/website/pages?venue_id=' + ware, { slug: 'zqb-news', title: 'Zqb News', kind: 'page', blocks: [] }))
  await sql`UPDATE website_config SET ga4_measurement_id = 'G-ZQBLOC', fb_pixel_id = '8880001234' WHERE venue_id = ${ware}`
  // A verified custom domain shows the live site.
  await sql`UPDATE tenant_site SET custom_domain = ${DOMAIN}, custom_domain_verified = true WHERE tenant_id = ${ids.a}`
  // Staging without its password, so a test can open it.
  await ok(owner.put('/api/website/tenant-site/staging-access', { password: null }))
  await publish()
})
after(closeApp)

test('the banner shows on the live site as soon as it is saved, with no publish, and is never waiting to publish', async () => {
  assert.equal((await status()).in_sync, true, 'published and unchanged')
  assert.doesNotMatch((await page('/')).body, /data-site-banner/, 'no banner yet')

  await saveBanner({ banner_enabled: true, banner_text: 'Zqb snow day: closed', banner_severity: 'alert', banner_link_url: '#menu', banner_link_text: 'Zqb more' })

  for (const [url, host] of [...PAGES.map(u => [u, LIVE]), ['/', DOMAIN], ['/locations/zqx-ware', DOMAIN], ['/', STAGING], ['/locations/zqx-ware', STAGING]]) {
    const res = await page(url, host)
    assert.equal(res.status, 200, host + url + ' ' + res.body.slice(0, 200))
    assert.match(res.body, /<div data-site-banner="alert" style="\s*background: #fef2f2;/, host + url + ': the urgent banner')
    assert.match(res.body, /<span>Zqb snow day: closed<\/span>/, host + url)
    assert.match(res.body, /<a href="#menu"[^>]*>\s*Zqb more\s*<\/a>/, host + url + ': its link')
  }

  const s = await status()
  assert.equal(s.in_sync, true, 'nothing waiting to publish: ' + JSON.stringify(s.changes))
  assert.ok(!s.changes.some(c => /banner/i.test(c.label)))

  const json = await page('/api/site/zqx-site', 'localhost')
  assert.equal(json.status, 200, json.body.slice(0, 200))
  const bundle = JSON.parse(json.body)
  assert.deepEqual(bundle.banner, { text: 'Zqb snow day: closed', severity: 'alert', link_url: '#menu', link_text: 'Zqb more' }, 'the JSON site API: the live banner')
  assert.equal(bundle.brand, undefined, 'the old brand alias is gone')

  // A publish copies none of it.
  await publish()
  assert.deepEqual(bannerKeys(await snapshotSite(ids.a)), [], 'no banner field in the published copy')

  // Off: gone at once, everywhere, still with nothing to publish.
  await saveBanner({ banner_enabled: false })
  for (const [url, host] of [['/', LIVE], ['/locations/zqx-ware', LIVE], ['/order', LIVE], ['/', DOMAIN], ['/', STAGING]]) {
    const res = await page(url, host)
    assert.equal(res.status, 200, host + url)
    assert.doesNotMatch(res.body, /data-site-banner|Zqb snow day/, host + url + ': no banner')
  }
  assert.equal((await status()).in_sync, true)
  assert.equal(JSON.parse((await page('/api/site/zqx-site', 'localhost')).body).banner, null)

  // Switched on with no words: nothing to show.
  await saveBanner({ banner_enabled: true, banner_text: '   ' })
  assert.doesNotMatch((await page('/')).body, /data-site-banner/, 'on with no words shows nothing')
  await saveBanner({ banner_enabled: false, banner_text: null })
})

test('a published copy holding an old banner never shows it, and Override staging leaves the live banner as it is', async () => {
  await saveBanner({ banner_enabled: false, banner_text: 'Zqb live words', banner_severity: 'info' })
  // A copy saved before migration 339 (082's backfill, every publish until
  // now) holds the banner as it was then.
  await sql`
    UPDATE tenant_site
       SET published_snapshot = jsonb_set(published_snapshot, '{tenant_site}',
             (published_snapshot -> 'tenant_site') || '{"banner_enabled": true, "banner_text": "Zqb old snow", "banner_severity": "warn"}'::jsonb)
     WHERE tenant_id = ${ids.a}`
  for (const url of ['/', '/locations/zqx-ware', '/p/zqx-about']) {
    const res = await page(url)
    assert.equal(res.status, 200, url)
    assert.doesNotMatch(res.body, /data-site-banner|Zqb old snow/, url + ': the old copy\'s banner is not shown')
  }
  assert.equal((await status()).in_sync, true, 'an old copy\'s banner is never compared')

  await saveBanner({ banner_enabled: true })
  await ok(owner.post('/api/website/tenant-site/override-staging', {}))
  const [row] = await sql`SELECT banner_enabled, banner_text, banner_severity FROM tenant_site WHERE tenant_id = ${ids.a}`
  assert.deepEqual({ ...row }, { banner_enabled: true, banner_text: 'Zqb live words', banner_severity: 'info' }, 'Override staging never writes the banner')
  const home = await page('/')
  assert.match(home.body, /data-site-banner="info"[^>]*>\s*<span>Zqb live words<\/span>/)
  assert.doesNotMatch(home.body, /Zqb old snow/)
  await saveBanner({ banner_enabled: false })
})

test('analytics run on every page of the live site and its custom domain, never on staging; the cookie banner stays on staging', async () => {
  for (const url of PAGES) {
    const live = await page(url)
    assert.equal(live.status, 200, 'live ' + url + ' ' + live.body.slice(0, 200))
    assert.match(live.body, new RegExp('googletagmanager\\.com/gtag/js\\?id=' + GA), 'live ' + url + ': GA4')
    assert.match(live.body, new RegExp("fbq\\('init', '" + PIXEL + "'\\)"), 'live ' + url + ': the pixel')
    assert.match(live.body, new RegExp('facebook\\.com/tr\\?id=' + PIXEL), 'live ' + url + ': the pixel without script')
    assert.doesNotMatch(live.body, /G-ZQBLOC|8880001234/, 'live ' + url + ': a location\'s own analytics columns are not read')

    const staging = await page(url, STAGING)
    assert.equal(staging.status, 200, 'staging ' + url + ' ' + staging.body.slice(0, 200))
    assert.doesNotMatch(staging.body, TRACKING, 'staging ' + url + ': no analytics')
    assert.doesNotMatch(staging.body, new RegExp(GA + '|' + PIXEL + '|G-ZQBLOC|8880001234'), 'staging ' + url + ': no ID either')
    assert.match(staging.body, /id="mc-cookie-banner"/, 'staging ' + url + ': the cookie banner stays')
    assert.match(staging.body, /<meta name="robots" content="noindex/, 'staging ' + url + ': not indexed')
  }
  const domain = await page('/', DOMAIN)
  assert.equal(domain.status, 200)
  assert.match(domain.body, new RegExp('gtag/js\\?id=' + GA), 'the custom domain is the live site')
  assert.match(domain.body, new RegExp("fbq\\('init', '" + PIXEL + "'\\)"))
})

test('a draft change to the analytics IDs runs nowhere: staging has none, the live site keeps the published ones', async () => {
  await ok(owner.patch('/api/website/tenant-site', { ga4_measurement_id: 'G-ZQXDRAFT', fb_pixel_id: '9990001234' }))
  for (const url of ['/', '/locations/zqx-ware', '/order']) {
    const staging = await page(url, STAGING)
    assert.doesNotMatch(staging.body, TRACKING, 'staging ' + url)
    assert.doesNotMatch(staging.body, /G-ZQXDRAFT|9990001234/, 'staging ' + url)
    const live = await page(url)
    assert.match(live.body, new RegExp('gtag/js\\?id=' + GA), 'live ' + url + ': the published ID')
    assert.doesNotMatch(live.body, /G-ZQXDRAFT|9990001234/, 'live ' + url + ': not the draft')
  }
  const s = await status()
  assert.deepEqual(s.changes.map(c => c.label), ['Analytics'], 'the IDs wait for a publish')
})

test('no template but the shared head writes tracking code', () => {
  const found = []
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = new URL(e.name + (e.isDirectory() ? '/' : ''), dir)
      if (e.isDirectory()) walk(p)
      else if (/\.(eta|js)$/.test(e.name) && TRACKING.test(fs.readFileSync(p, 'utf8'))) found.push(p.pathname.replace(/^.*\/api\/src\//, ''))
    }
  }
  walk(new URL('../src/views/', import.meta.url))
  walk(new URL('../src/assets/', import.meta.url))
  assert.deepEqual(found, ['views/site/shared/head.eta'])
  const head = fs.readFileSync(new URL('../src/views/site/shared/head.eta', import.meta.url), 'utf8')
  assert.match(head, /const analyticsOn = !it\.isStaging && !it\.blockPreview\n/, 'the one decision')
  assert.equal((head.match(/if \(analyticsOn && it\.config\.(ga4_measurement_id|fb_pixel_id)\)/g) || []).length, 2, 'both trackers behind it')
})

test('migration 339: the banner leaves every saved copy, the rest stays, a row with nothing to change is left alone, a second run changes nothing', async () => {
  // Other Co: published since the banner left the lists, so its copy has none.
  await ok(other.patch('/api/website/tenant-site', { subdomain_slug: 'zqb-other' }))
  await publish(other)
  assert.deepEqual(bannerKeys(await snapshotSite(ids.b)), [])
  const otherBefore = (await sql`SELECT published_snapshot, updated_at FROM tenant_site WHERE tenant_id = ${ids.b}`)[0]

  // Thai House: a copy as 082's backfill and every publish until now left it.
  await sql`
    UPDATE tenant_site
       SET published_snapshot = jsonb_set(published_snapshot, '{tenant_site}', (published_snapshot -> 'tenant_site') || ${sql.json({
         banner_enabled: true, banner_text: 'Zqb old snow', banner_link_url: '/p/zqx-about', banner_link_text: 'Zqb why', banner_severity: 'warn',
       })}::jsonb)
     WHERE tenant_id = ${ids.a}`
  const ours = await snapshotSite(ids.a)
  assert.deepEqual(bannerKeys(ours).sort(), [...SITE_BANNER_FIELDS].sort(), 'planted')
  const [whole] = await sql`SELECT published_snapshot FROM tenant_site WHERE tenant_id = ${ids.a}`

  await migrate()

  const [after1] = await sql`SELECT published_snapshot FROM tenant_site WHERE tenant_id = ${ids.a}`
  assert.deepEqual(bannerKeys(after1.published_snapshot.tenant_site), [], 'the banner is out of the copy')
  assert.deepEqual(after1.published_snapshot.tenant_site, withoutBanner(ours), 'every other field of the site kept')
  for (const part of ['tenant_pages', 'venue_configs', 'venue_pages']) {
    assert.deepEqual(after1.published_snapshot[part], whole.published_snapshot[part], part + ' kept')
  }
  const otherAfter = (await sql`SELECT published_snapshot, updated_at FROM tenant_site WHERE tenant_id = ${ids.b}`)[0]
  assert.deepEqual(otherAfter, otherBefore, 'a copy with no banner is not touched: its updated_at too')

  // One key is enough to be cleaned.
  await sql`UPDATE tenant_site SET published_snapshot = jsonb_set(published_snapshot, '{tenant_site,banner_text}', '"Zqb other old"') WHERE tenant_id = ${ids.b}`
  await migrate()
  assert.deepEqual(bannerKeys(await snapshotSite(ids.b)), [])

  const everything = async () => sql`SELECT * FROM tenant_site ORDER BY tenant_id`
  const once = await everything()
  await migrate()
  assert.deepEqual(await everything(), once, 'running it again changes nothing')
  assert.equal((await status()).changes.some(c => /banner/i.test(c.label)), false)
})

test('the banner\'s one list: the migration names it, and no publish list does', () => {
  const lists = [...MIGRATION.matchAll(/ARRAY\[([^\]]+)\]/g)].map(m => m[1].split(',').map(s => s.trim().replace(/^'|'$/g, '')))
  assert.equal(lists.length, 2)
  for (const l of lists) assert.deepEqual(l, SITE_BANNER_FIELDS, 'the migration\'s list is SITE_BANNER_FIELDS')
  assert.deepEqual(SITE_BANNER_FIELDS.filter(f => TENANT_SITE_CONTENT_FIELDS.includes(f)), [], 'a publish copies none of it')
})
