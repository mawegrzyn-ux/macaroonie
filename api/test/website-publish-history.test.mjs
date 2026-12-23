// Website S3 part 2 (docs/WEBSITE_BUILDER.md S3, migration 340): publish
// history and roll back. Each publish is a History row (who, how, what
// changed, the check's errors) that the live site serves; the same content
// twice adds no row; the last 10 are kept. Copy to staging brings a version
// back into the draft rows, keeping the banner, the brand and theme (unless
// ticked), each location's facts and the analytics and widget setup; pages
// made since stay as drafts. Put live now checks the version first and
// writes nothing on a refusal.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { AS_PEPPER } from '../src/middleware/via.js'
import { publishQueue } from '../src/jobs/queues.js'
import { runScheduledPublish } from '../src/jobs/website-publish.js'
import { getStorage } from '../src/services/storageSvc.js'

let ids, owner, admin, operator, viewer, other, W, theirPublish
const OWNER_EMAIL = A.owner + '@test.local'

const site = { host: 'zqx-site.' + env.PUBLIC_ROOT_DOMAIN }
async function page(url) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...site } })
  return { status: res.statusCode, body: res.body }
}
const URL_TS = '/api/website/tenant-site'
const history = () => ok(owner.get(URL_TS + '/publishes'))
const status = () => ok(owner.get(URL_TS + '/publish-status'))
const publish = (who = owner, headers) => ok(who.post(URL_TS + '/publish', { accept_errors: true }, headers))
const patchSite = body => ok(owner.patch(URL_TS, body))
const siteRow = async () => (await sql`SELECT * FROM tenant_site WHERE tenant_id = ${ids.a}`)[0]
const configRow = async () => (await sql`SELECT * FROM website_config WHERE tenant_id = ${ids.a} AND venue_id = ${W}`)[0]
const pageRows = () => sql`SELECT id, slug, title, is_published, system_key, blocks FROM website_pages WHERE tenant_id = ${ids.a} AND venue_id IS NULL ORDER BY slug`
const homeBlocks = async () => (await siteRow()).home_blocks || []
const liveCopy = async () => (await sql`
  SELECT wp.* FROM website_publishes wp JOIN tenant_site ts ON ts.live_publish_id = wp.id
   WHERE ts.tenant_id = ${ids.a}`)[0]
const text = (id, words) => ({ id, type: 'text', data: { html: '<p>' + words + '</p>' } })

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  W = filled.ids.venue
  const theirs = await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  assert.deepEqual(theirs.failed, [], 'fixtures for B')
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  other = as(B.owner, ids.b)
  theirPublish = (await ok(other.get(URL_TS + '/publishes')))[0]
  assert.ok(theirPublish, 'the fixtures publish B\'s site once')
  await patchSite({ is_published: true, meta_description: 'Zqh site words.' })
  // Operators edit the site but can't lock blocks; viewers only look.
  const roles = await ok(owner.get('/api/access/roles'))
  for (const [key, level] of [['operator', 'manage'], ['viewer', 'view']]) {
    const role = roles.find(r => r.key === key)
    await ok(owner.patch('/api/access/roles/' + role.id, { permissions: { ...role.permissions, website: level } }))
  }
})
after(closeApp)

test('a publish records who, how, what changed and the check\'s errors; the same content again adds no row', async () => {
  const first = await history()
  assert.equal(first.length, 1, 'the fixtures published once')
  assert.equal(first[0].how, 'now')
  assert.equal(first[0].by_name, OWNER_EMAIL)
  assert.equal(first[0].is_live, true)

  const base = await homeBlocks()
  await patchSite({ meta_title: 'Zqh title one', home_blocks: [...base, { id: 'zqh-broken', type: 'text', data: { html: '<p><a href="/p/zqh-nowhere">x</a></p>' } }] })
  await ok(owner.post('/api/website/pages', { slug: 'zqh-news', title: 'Zqh news', kind: 'page', is_published: true, meta_description: 'd', blocks: [] }))
  assert.equal((await owner.post(URL_TS + '/publish', {})).status, 409, 'the broken link stops a publish without the tick')
  const r = await publish()
  assert.equal(r.identical, false)
  assert.equal(r.publish.how, 'now')
  assert.equal(r.publish.by_name, OWNER_EMAIL)
  assert.ok(r.publish.check_errors >= 1, 'went out with the broken link: ' + r.publish.check_errors)
  const labels = r.publish.changes.map(c => c.label)
  for (const l of ['Home page', 'On Google', 'New page "Zqh news"']) assert.ok(labels.includes(l), l + ' in ' + JSON.stringify(labels))
  assert.ok(r.publish.changes.find(c => c.label === 'New page "Zqh news"').page_id, 'a page change names its page')

  const s = await status()
  assert.equal(s.in_sync, true)
  assert.equal(s.publish_id, r.publish.id)
  assert.equal(s.how, 'now')
  assert.equal(s.by_name, OWNER_EMAIL)
  assert.equal(new Date(s.published_at).getTime(), new Date(r.publish.published_at).getTime(), 'Last published is the History row')
  assert.equal((await siteRow()).live_publish_id, r.publish.id, 'the live site serves it')
  assert.match((await page('/')).body, /Zqh title one/)

  // The same content again: no row, Last published unchanged.
  const again = await publish()
  assert.equal(again.identical, true)
  assert.equal(again.publish.id, r.publish.id)
  assert.equal((await history()).length, 2)
  assert.equal(new Date((await status()).published_at).getTime(), new Date(r.publish.published_at).getTime())

  // Two publishes at once: one row, the other finds it identical.
  await patchSite({ meta_title: 'Zqh title two', home_blocks: base })
  const both = await Promise.all([publish(), publish()])
  assert.deepEqual(both.map(b => b.identical).sort(), [false, true])
  assert.equal((await history()).length, 3)
  assert.equal((await history())[0].check_errors, 0, 'checked, no errors now')
})

test('History keeps the last 10 publishes', async () => {
  const before = await history()
  const oldest = before[before.length - 1]
  for (let i = 1; i <= 9; i++) {
    await patchSite({ meta_description: 'Zqh words ' + i })
    await publish()
  }
  const list = await history()
  assert.equal(list.length, 10)
  assert.equal(list.filter(p => p.is_live).length, 1)
  assert.equal(list[0].is_live, true, 'the newest is live')
  assert.ok(!list.some(p => p.id === oldest.id), 'the oldest dropped off')
  // Removed, not only hidden: a version off the list is kept only while a
  // preview link shows it (decision 14; the fixtures link their publish).
  const rows = await sql`
    SELECT wp.id, EXISTS (SELECT 1 FROM website_preview_links pl WHERE pl.publish_id = wp.id) AS linked
      FROM website_publishes wp WHERE wp.tenant_id = ${ids.a} AND wp.kind = 'publish'`
  const off = rows.filter(r => !list.some(p => p.id === r.id))
  assert.ok(rows.length >= 10)
  assert.deepEqual(off.filter(r => !r.linked), [], 'removed, not only hidden')
  assert.equal((await ok(other.get(URL_TS + '/publishes'))).length, 1, 'the other group\'s History untouched')
})

test('Pepper\'s publish is recorded as Pepper\'s, for the person; a browser can\'t mark its own', async () => {
  await patchSite({ meta_description: 'Zqh by Pepper' })
  const r = await publish(owner, AS_PEPPER)
  assert.equal(r.publish.how, 'pepper')
  assert.equal(r.publish.by_name, OWNER_EMAIL)

  // The mark without the internal-call secret is ignored.
  await patchSite({ meta_description: 'Zqh by a browser' })
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: URL_TS + '/publish',
    headers: { authorization: 'Bearer test:' + A.owner, 'x-tenant-id': ids.a, 'content-type': 'application/json', ...AS_PEPPER },
    payload: JSON.stringify({ accept_errors: true }),
  })
  assert.equal(res.statusCode, 200, res.body)
  assert.equal(res.json().publish.how, 'now')
})

test('a scheduled publish records who scheduled it', async () => {
  await patchSite({ meta_description: 'Zqh scheduled' })
  const at = new Date(Date.now() + 3600_000).toISOString()
  await ok(owner.post(URL_TS + '/schedule-publish', { at, accept_errors: true }))
  const job = await publishQueue.getJob('publish-' + ids.a)
  assert.ok(job, 'queued')
  assert.deepEqual(job.data, { tenantId: ids.a, by: OWNER_EMAIL })
  await job.remove()
  const r = await runScheduledPublish(job.data)        // what the worker does when it comes due
  assert.equal(r.publish.how, 'scheduled')
  assert.equal(r.publish.by_name, OWNER_EMAIL)
  assert.equal((await siteRow()).scheduled_publish_at, null)
  // A job queued before History was kept has no name.
  await patchSite({ meta_description: 'Zqh scheduled long ago' })
  assert.equal((await runScheduledPublish({ tenantId: ids.a })).publish.by_name, null)
})

test('Copy to staging: words and pages come back; banner, brand, location facts and setup stay; newer pages kept as drafts', async () => {
  const base = await homeBlocks()
  // The version to go back to.
  await patchSite({ meta_title: 'Zqh version title', primary_colour: '#111111', ga4_measurement_id: 'G-ZQHOLD', home_blocks: [...base, text('zqh-v', 'Zqh version words')] })
  await ok(owner.patch('/api/website/config?venue_id=' + W, { hero_heading: 'Zqh version hero', phone: '01000 000001', email: 'old@zqh.test', address_line1: '1 Old Road' }))
  const about = await ok(owner.post('/api/website/pages', { slug: 'zqh-about', title: 'Zqh About then', kind: 'page', is_published: true, meta_description: 'd', blocks: [text('zqh-ab', 'Zqh about then')] }))
  const version = (await publish()).publish

  // Then: everything changes and goes live; one more change waits.
  await patchSite({
    meta_title: 'Zqh newer title', primary_colour: '#222222', ga4_measurement_id: 'G-ZQHNEW',
    banner_enabled: true, banner_text: 'Zqh banner now', home_blocks: [...base, text('zqh-v', 'Zqh newer words')],
  })
  await ok(owner.patch('/api/website/config?venue_id=' + W, { hero_heading: 'Zqh newer hero', phone: '02000 000002', email: 'new@zqh.test', address_line1: '2 New Road' }))
  await ok(owner.patch('/api/website/pages/' + about.id, { title: 'Zqh About now', slug: 'zqh-about-us' }))
  const newer = await ok(owner.post('/api/website/pages', { slug: 'zqh-about', title: 'Zqh newer page', kind: 'page', is_published: true, meta_description: 'd', blocks: [] }))
  await publish()
  await patchSite({ meta_title: 'Zqh unpublished title' })
  // Made since the last publish: published in staging, on no live site.
  const fresh = await ok(owner.post('/api/website/pages', { slug: 'zqh-fresh', title: 'Zqh fresh page', kind: 'page', is_published: true, meta_description: 'd', blocks: [] }))
  const systemBefore = (await pageRows()).filter(p => p.system_key)

  // What it would do.
  const pre = await ok(owner.get(URL_TS + '/publishes/' + version.id))
  assert.equal(pre.version.id, version.id)
  assert.equal(pre.version.is_live, false)
  assert.equal(pre.brand_differs, true, 'the colour differs')
  assert.ok(pre.kept.some(k => /brand and theme/.test(k)), 'kept: the brand')
  assert.deepEqual(pre.lost.map(c => c.label), ['On Google'], 'the waiting change it replaces')
  const draft = pre.drafts.find(d => d.id === newer.id)
  assert.equal(draft?.renamed_to, 'zqh-about-2')
  assert.equal(draft.was_live, true, 'on the live site, so it comes off it')
  assert.equal(pre.drafts.find(d => d.id === fresh.id)?.was_live, false, 'never live: nothing comes off the live site')
  assert.equal(pre.check.checked, true)
  assert.ok(!(await ok(owner.get(URL_TS + '/publishes/' + version.id + '?brand=true'))).kept.some(k => /brand and theme/.test(k)), 'ticked: the brand comes back')

  const r = await ok(owner.post(URL_TS + '/publishes/' + version.id + '/restore', {}))
  assert.equal(r.version.id, version.id)
  assert.ok(r.drafts.some(d => d.id === newer.id && d.renamed_to === 'zqh-about-2' && d.was_live))
  assert.ok(r.drafts.some(d => d.id === fresh.id && !d.was_live), 'the answer says the same')

  const ts = await siteRow()
  assert.equal(ts.meta_title, 'Zqh version title', 'words back')
  assert.ok(ts.home_blocks.some(b => b.id === 'zqh-v' && /Zqh version words/.test(b.data.html)), 'home blocks back')
  assert.equal(ts.primary_colour, '#222222', 'brand kept')
  assert.equal(ts.ga4_measurement_id, 'G-ZQHNEW', 'analytics kept')
  assert.equal(ts.banner_enabled, true, 'banner kept')
  assert.equal(ts.banner_text, 'Zqh banner now')
  const cfg = await configRow()
  assert.equal(cfg.hero_heading, 'Zqh version hero', 'location words back')
  // What a booking email reads stays as it is.
  assert.deepEqual([cfg.phone, cfg.email, cfg.address_line1], ['02000 000002', 'new@zqh.test', '2 New Road'])

  const pages = await pageRows()
  const back = pages.find(p => p.id === about.id)
  assert.deepEqual([back.slug, back.title, back.is_published], ['zqh-about', 'Zqh About then', true])
  const kept = pages.find(p => p.id === newer.id)
  assert.deepEqual([kept.slug, kept.is_published], ['zqh-about-2', false], 'kept as a draft, renamed')
  assert.deepEqual(pages.filter(p => p.system_key).map(p => [p.id, p.system_key]), systemBefore.map(p => [p.id, p.system_key]), 'built-in pages kept')

  // Nothing went live.
  assert.match((await page('/')).body, /Zqh newer words/)
  assert.equal((await status()).in_sync, false)

  // The brand tick brings the theme back.
  await ok(owner.post(URL_TS + '/publishes/' + version.id + '/restore', { brand: true }))
  assert.equal((await siteRow()).primary_colour, '#111111')
  assert.equal((await siteRow()).ga4_measurement_id, 'G-ZQHNEW', 'analytics still kept')
  await patchSite({ banner_enabled: false, home_blocks: base })
})

test('built-in pages are matched by kind; a location deleted since is skipped', async () => {
  const [loyalty] = (await pageRows()).filter(p => p.system_key === 'loyalty')
  await publish()
  const version = (await history())[0]
  // The version's loyalty page under another id, and a location gone since.
  const ghost = randomUUID()
  await sql`
    UPDATE website_publishes
       SET snapshot = jsonb_set(jsonb_set(jsonb_set(snapshot, '{tenant_pages}', (
             SELECT jsonb_agg(CASE WHEN p->>'system_key' = 'loyalty'
                                   THEN p || ${sql.json({ id: randomUUID(), title: 'Zqh loyalty then' })} ELSE p END)
               FROM jsonb_array_elements(snapshot->'tenant_pages') p)),
             ${['venue_configs', ghost]}, ${sql.json({ id: randomUUID(), hero_heading: 'Zqh ghost' })}),
             ${['venue_pages', ghost]}, ${sql.json([{ id: randomUUID(), slug: 'zqh-ghost', title: 'Zqh ghost page', kind: 'page', blocks: [] }])})
     WHERE id = ${version.id}`
  await ok(owner.post(URL_TS + '/publishes/' + version.id + '/restore', {}))
  const now = (await pageRows()).filter(p => p.system_key === 'loyalty')
  assert.equal(now.length, 1, 'one loyalty page')
  assert.equal(now[0].id, loyalty.id, 'today\'s page, not a second one')
  assert.equal(now[0].title, 'Zqh loyalty then', 'with the version\'s content')
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM website_pages WHERE tenant_id = ${ids.a} AND slug = 'zqh-ghost'`
  assert.equal(n, 0, 'the gone location skipped')
})

test('locks: rolling back over a locked block needs an owner or an admin; one on a page kept as a draft doesn\'t count', async () => {
  const base = await homeBlocks()
  await publish()
  const version = (await history())[0]
  await patchSite({ home_blocks: [...base, { ...text('zqh-lock', 'Zqh locked'), locked: true }] })
  const r = await operator.post(URL_TS + '/publishes/' + version.id + '/restore', {})
  assert.equal(r.status, 403)
  assert.equal(r.json.code, 'locked_blocks')
  assert.deepEqual(r.json.locked_ids, ['zqh-lock'])
  assert.ok((await homeBlocks()).some(b => b.id === 'zqh-lock'), 'nothing written')
  const put = await operator.post(URL_TS + '/publishes/' + version.id + '/put-live', { accept_errors: true })
  assert.equal(put.status, 403, 'Put live now too')
  assert.equal((await history())[0].id, version.id, 'nothing published')
  await ok(admin.post(URL_TS + '/publishes/' + version.id + '/restore', {}))
  assert.ok(!(await homeBlocks()).some(b => b.id === 'zqh-lock'), 'an admin can')

  // A newer page with a locked block is kept as a draft, untouched.
  const p = await ok(owner.post('/api/website/pages', { slug: 'zqh-locked-page', title: 'Zqh locked page', kind: 'page', is_published: true, meta_description: 'd', blocks: [{ ...text('zqh-plock', 'Zqh'), locked: true }] }))
  await ok(operator.post(URL_TS + '/publishes/' + version.id + '/restore', {}))
  const kept = (await pageRows()).find(x => x.id === p.id)
  assert.equal(kept.is_published, false)
  assert.ok(kept.blocks.some(b => b.id === 'zqh-plock' && b.locked))
})

test('Put live now: checked first and nothing written on a refusal; accepted, the version goes live with the live copy\'s kept settings', async () => {
  const base = await homeBlocks()
  await patchSite({ ga4_measurement_id: 'G-ZQHLIVE', home_blocks: [...base, text('zqh-k', 'Zqh K words'), { id: 'zqh-kbad', type: 'text', data: { html: '<p><a href="/p/zqh-none">x</a></p>' } }] })
  const k = (await publish()).publish
  await patchSite({ home_blocks: [...base, text('zqh-k', 'Zqh after words')] })
  await publish()
  // Waiting on staging, never published.
  await patchSite({ ga4_measurement_id: 'G-ZQHSTAGE', meta_title: 'Zqh staging only' })

  const stagingBefore = await siteRow()
  const historyBefore = await history()
  const refused = await owner.post(URL_TS + '/publishes/' + k.id + '/put-live', {})
  assert.equal(refused.status, 409)
  assert.equal(refused.json.code, 'publish_check')
  const stagingAfter = await siteRow()
  assert.deepEqual(stagingAfter.home_blocks, stagingBefore.home_blocks, 'staging untouched')
  assert.equal(new Date(stagingAfter.updated_at).getTime(), new Date(stagingBefore.updated_at).getTime())
  assert.equal(stagingAfter.live_publish_id, stagingBefore.live_publish_id, 'the live site untouched')
  assert.deepEqual((await history()).map(p => p.id), historyBefore.map(p => p.id))

  const r = await ok(owner.post(URL_TS + '/publishes/' + k.id + '/put-live', { accept_errors: true }))
  assert.equal(r.identical, false)
  assert.equal(r.publish.how, 'put_live')
  assert.equal(r.publish.by_name, OWNER_EMAIL)
  assert.equal(r.publish.restored_from, k.id)
  assert.equal(new Date(r.publish.restored_from_at).getTime(), new Date(k.published_at).getTime())
  assert.ok(r.publish.check_errors >= 1)
  assert.equal((await siteRow()).live_publish_id, r.publish.id)
  const body = (await page('/')).body
  assert.match(body, /Zqh K words/)
  assert.doesNotMatch(body, /Zqh staging only/)
  assert.match(body, /G-ZQHLIVE/, 'analytics as live')
  assert.doesNotMatch(body, /G-ZQHSTAGE/, 'staging\'s unpublished setting didn\'t slip out')
  const live = await liveCopy()
  assert.equal(live.snapshot.tenant_site.ga4_measurement_id, 'G-ZQHLIVE')
  const staged = await siteRow()
  assert.equal(staged.ga4_measurement_id, 'G-ZQHSTAGE', 'staging keeps its own')
  assert.ok(staged.home_blocks.some(b => b.id === 'zqh-k' && /Zqh K words/.test(b.data.html)), 'and the version')
  const s = await status()
  assert.equal(s.how, 'put_live')
  await patchSite({ ga4_measurement_id: null, home_blocks: base })
})

test('Put live now\'s brand tick is judged against the live site, not only staging', async () => {
  await patchSite({ primary_colour: '#aa0000' })
  const red = (await publish()).publish
  await patchSite({ primary_colour: '#0000aa' })
  await publish()
  // Staging back to the version's brand, not published: the live site is still blue.
  await patchSite({ primary_colour: '#aa0000' })
  const pre = await ok(owner.get(URL_TS + '/publishes/' + red.id))
  assert.equal(pre.brand_differs, false, 'staging already has the version\'s brand')
  assert.equal(pre.brand_differs_live, true, 'the live site hasn\'t: Put live now offers the tick')
  const ticked = await ok(owner.get(URL_TS + '/publishes/' + red.id + '?brand=true'))
  assert.ok(!ticked.lost.some(c => c.label === 'Brand & theme'), 'ticked, it writes the brand staging already has: nothing lost')

  // Unticked, the live site keeps its own brand; ticked, the version's goes live.
  await ok(owner.post(URL_TS + '/publishes/' + red.id + '/put-live', { accept_errors: true }))
  assert.equal((await liveCopy()).snapshot.tenant_site.primary_colour, '#0000aa', 'unticked: as live')
  await ok(owner.post(URL_TS + '/publishes/' + red.id + '/put-live', { brand: true, accept_errors: true }))
  assert.equal((await liveCopy()).snapshot.tenant_site.primary_colour, '#aa0000', 'ticked: the version\'s brand is live')
  const after = await ok(owner.get(URL_TS + '/publishes/' + red.id))
  assert.deepEqual([after.brand_differs, after.brand_differs_live], [false, false], 'nothing left to bring back')
})

test('the preview of a version: files no longer stored, the check, a scheduled publish', async () => {
  const base = await homeBlocks()
  const storage = getStorage()
  const here = '/uploads/' + ids.a + '/website/zqh-here.jpg'
  await fs.mkdir(path.join(storage.baseDir, ids.a, 'website'), { recursive: true })
  await fs.writeFile(path.join(storage.baseDir, ids.a, 'website', 'zqh-here.jpg'), 'x')
  const gone = '/uploads/' + ids.a + '/website/zqh-gone.jpg'
  await patchSite({ home_blocks: [...base,
    { id: 'zqh-img1', type: 'image', data: { url: here, alt: 'here' } },
    { id: 'zqh-img2', type: 'image', data: { url: gone, alt: 'gone' } },
    text('zqh-ext', '<img src="https://example.com/zqh-elsewhere.jpg">'),
  ] })
  const version = (await publish()).publish
  await patchSite({ home_blocks: base })
  await publish()
  await ok(owner.post(URL_TS + '/schedule-publish', { at: new Date(Date.now() + 3600_000).toISOString(), accept_errors: true }))

  const pre = await ok(owner.get(URL_TS + '/publishes/' + version.id))
  assert.deepEqual(pre.missing_files, { count: 1, words: '1 picture', urls: [gone] }, 'only our own upload that is gone')
  const w = pre.check.warnings.find(x => x.code === 'missing_file')
  assert.equal(w?.block_id, 'zqh-img2', 'the check names the block')
  assert.ok(pre.scheduled_publish_at, 'the scheduled publish waiting')

  // Copy to staging, cancelling the scheduled publish.
  await ok(owner.post(URL_TS + '/publishes/' + version.id + '/restore', { cancel_scheduled: true }))
  assert.equal((await siteRow()).scheduled_publish_at, null)
  assert.equal(await publishQueue.getJob('publish-' + ids.a), undefined, 'the job is gone')
  await patchSite({ home_blocks: base })
})

test('a draft of a page the version has: the confirm says its unpublished work is replaced, and both roll backs replace it and publish it again', async () => {
  const pageRow = async id => (await sql`SELECT is_published, blocks FROM website_pages WHERE id = ${id} AND tenant_id = ${ids.a}`)[0]
  const make = (slug, title, words, at = '') => ok(owner.post('/api/website/pages' + at, { slug, title, kind: 'page', is_published: true, meta_description: 'd', blocks: [text(slug, words)] }))
  const [{ name: ware }] = await sql`SELECT name FROM venues WHERE id = ${W} AND tenant_id = ${ids.a}`
  // The version: the summer page published with its 2026 words, and four
  // pages (one a location's) that stay live in the next version too.
  const summer = await make('zqh-summer', 'Zqh summer', 'Zqh 2026 words')
  const both = await make('zqh-both', 'Zqh both', 'Zqh both words')
  const same = await make('zqh-same', 'Zqh same', 'Zqh same words')
  const loc = await make('zqh-loc', 'Zqh loc', 'Zqh loc words', '?venue_id=' + W)
  const gone = await make('zqh-gone-page', 'Zqh gone page', 'Zqh gone words')
  const v1 = (await publish()).publish
  // The summer page taken off and that published.
  await ok(owner.patch('/api/website/pages/' + summer.id, { is_published: false }))
  const v2 = (await publish()).publish
  // A draft with the version's words that the live site hasn't either: staging
  // and the live site agree it is off, so bringing it back loses nothing.
  const quiet = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  assert.ok(!quiet.lost.some(c => /"Zqh (summer|both|same|loc|gone page)"/.test(c.label)), 'nothing lost: ' + JSON.stringify(quiet.lost))
  // Since: the summer page reworked as a draft; one live page made a draft
  // with new words; two (one a location's) hidden as they are; one deleted.
  await ok(owner.patch('/api/website/pages/' + summer.id, { blocks: [text('zqh-summer', 'Zqh 2027 DRAFT WORK')] }))
  await ok(owner.patch('/api/website/pages/' + both.id, { is_published: false, blocks: [text('zqh-both', 'Zqh both draft')] }))
  await ok(owner.patch('/api/website/pages/' + same.id, { is_published: false }))
  await ok(owner.patch('/api/website/pages/' + loc.id, { is_published: false }))
  await ok(owner.delete('/api/website/pages/' + gone.id))

  const pre = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  const byLabel = (a, b) => a.label.localeCompare(b.label)
  const ours = pre.lost.filter(c => /"Zqh (summer|both|same|loc|gone page)"/.test(c.label))
  assert.deepEqual(ours.sort(byLabel), [
    { label: 'Page "Zqh both"', kind: 'draft' },
    { label: 'Page "Zqh gone page" deleted', kind: 'removed' },
    { label: 'Page "Zqh same" hidden', kind: 'removed' },
    { label: 'Page "Zqh summer"', kind: 'draft' },
    { label: ware + ': page "Zqh loc" hidden', kind: 'removed' },
  ].sort(byLabel), 'drafts with work as drafts; live pages hidden as they are (the site\'s and a location\'s) as hidden, since the roll back shows them again')
  assert.ok(!pre.drafts.some(d => [summer.id, both.id, same.id, loc.id].includes(d.id)), 'not kept as drafts: the version has them')
  // Copy to staging on the Live row (staging back to the live site): the hides are lost too.
  const onLive = await ok(owner.get(URL_TS + '/publishes/' + v2.id))
  assert.deepEqual(onLive.lost.filter(c => /"Zqh (same|loc)"/.test(c.label)).sort(byLabel), [
    { label: 'Page "Zqh same" hidden', kind: 'removed' },
    { label: ware + ': page "Zqh loc" hidden', kind: 'removed' },
  ].sort(byLabel))

  // Copy to staging: the draft's work replaced, published again on staging.
  await ok(owner.post(URL_TS + '/publishes/' + v1.id + '/restore', {}))
  const copied = await pageRow(summer.id)
  assert.equal(copied.is_published, true, 'published again on staging')
  assert.match(JSON.stringify(copied.blocks), /Zqh 2026 words/)
  assert.equal((await page('/p/zqh-summer')).status, 404, 'not live until a publish')
  for (const p of [same, loc]) assert.equal((await pageRow(p.id)).is_published, true, 'the hide undone, as the confirm said')

  // Put live now: the same, on staging and the live site.
  await ok(owner.patch('/api/website/pages/' + summer.id, { is_published: false, blocks: [text('zqh-summer', 'Zqh 2027 DRAFT WORK')] }))
  const again = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  assert.deepEqual(again.lost.filter(c => /"Zqh (summer|both|same|loc)"/.test(c.label)), [{ label: 'Page "Zqh summer"', kind: 'draft' }],
    'only the summer draft: staging has the version\'s other pages now')
  await ok(owner.post(URL_TS + '/publishes/' + v1.id + '/put-live', { accept_errors: true }))
  assert.equal((await pageRow(summer.id)).is_published, true)
  const live = await page('/p/zqh-summer')
  assert.equal(live.status, 200)
  assert.match(live.body, /Zqh 2026 words/)
  assert.doesNotMatch(live.body, /Zqh 2027 DRAFT WORK/)
})

test('the files a roll back would show blank are among what it takes from the version: a logo it keeps never counts', async () => {
  const lookWarnings = pre => pre.check.warnings.filter(w => w.code === 'missing_file' && !w.block_id && /logo/.test(w.text))
  // The version's logo is gone: counted only when the brand comes back.
  const logo = '/uploads/' + ids.a + '/website/zqh-logo-gone.png'
  await patchSite({ logo_url: logo })
  const v1 = (await publish()).publish
  await patchSite({ logo_url: null })
  await publish()
  for (const brand of [false, true]) {
    const pre = await ok(owner.get(URL_TS + '/publishes/' + v1.id + '?brand=' + brand))
    assert.equal(pre.brand_differs, true, 'the logo differs')
    assert.equal(pre.missing_files.urls.includes(logo), brand, 'both actions, brand ' + brand)
    assert.equal(lookWarnings(pre).length, brand ? 1 : 0, 'the check warns of the site\'s look only when the logo comes back')
  }
  // Unticked, the live site and staging keep the logo they have.
  await ok(owner.post(URL_TS + '/publishes/' + v1.id + '/put-live', { accept_errors: true }))
  assert.equal((await liveCopy()).snapshot.tenant_site.logo_url, null)
  assert.equal((await siteRow()).logo_url, null)

  // The live site's own logo is gone and the version has none: Put live now
  // keeps it (unticked) or takes it away (ticked), so it never counts.
  const liveLogo = '/uploads/' + ids.a + '/website/zqh-live-logo-gone.png'
  const v2 = (await publish()).publish
  await patchSite({ logo_url: liveLogo })
  await publish()
  for (const brand of [false, true]) {
    const pre = await ok(owner.get(URL_TS + '/publishes/' + v2.id + '?brand=' + brand))
    assert.deepEqual(pre.missing_files, { count: 0, words: null, urls: [] }, 'brand ' + brand)
    assert.equal(lookWarnings(pre).length, 0, 'no warning of a logo the action leaves as it is, brand ' + brand)
  }
  await patchSite({ logo_url: null })
  await publish()
})

test('the brand tick counts a location\'s own brand only while it shows, as the change list does', async () => {
  const setConfig = body => ok(owner.patch('/api/website/config?venue_id=' + W, body))
  await setConfig({ use_brand_override: false, primary_colour: '#123456' })
  const v1 = (await publish()).publish
  await setConfig({ primary_colour: '#654321' })
  const v2 = (await publish()).publish
  assert.ok(!v2.changes.some(c => /its own look$/.test(c.label)), 'the change list doesn\'t count it')
  const off = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  assert.deepEqual([off.brand_differs, off.brand_differs_live], [false, false], 'its own look is off on every side: nothing shows')
  // Staging shows the location's own look: the version's (off) differs from it.
  await setConfig({ use_brand_override: true })
  const on = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  assert.deepEqual([on.brand_differs, on.brand_differs_live], [true, false])
  await setConfig({ use_brand_override: false })
})

test('the confirm lists a setting only where the roll back overwrites a change since the last publish; the Live row lists every one it discards', async () => {
  const base = await homeBlocks()
  const setConfig = body => ok(owner.patch('/api/website/config?venue_id=' + W, body))
  const [{ name: ware }] = await sql`SELECT name FROM venues WHERE id = ${W} AND tenant_id = ${ids.a}`
  const ours = pre => pre.lost.map(c => c.label).filter(l => ['On Google', 'Home page', ware + ': its own page'].includes(l)).sort()
  const words = async w => {
    await patchSite({ meta_title: 'Zqh ' + w, home_blocks: [...base, text('zqh-set', 'Zqh home ' + w)] })
    await setConfig({ page_blocks: [text('zqh-setloc', 'Zqh location ' + w)] })
  }
  await words('one')
  const v1 = (await publish()).publish
  await words('two')
  const v2 = (await publish()).publish
  // Staging set back to the version's words, not published: the roll back
  // writes what staging already has, so nothing is lost.
  await words('one')
  const back = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  assert.deepEqual(ours(back), [], 'staging already holds the version\'s settings: ' + JSON.stringify(back.lost))
  // The Live row: staging back to the live copy, every unpublished change discarded.
  const onLive = await ok(owner.get(URL_TS + '/publishes/' + v2.id))
  assert.deepEqual(ours(onLive), ['Home page', 'On Google', ware + ': its own page'].sort())

  // A change staging shares with the version is not lost, even where the
  // version writes another field of the same area that staging hasn't
  // changed since the last publish (the title); one it overwrites is.
  await patchSite({ meta_title: 'Zqh A', meta_description: 'Zqh D0' })
  const va = (await publish()).publish
  await patchSite({ meta_title: 'Zqh B', meta_description: 'Zqh D1' })
  await publish()
  await patchSite({ meta_description: 'Zqh D0' })
  const shared = await ok(owner.get(URL_TS + '/publishes/' + va.id))
  assert.ok(!shared.lost.some(c => c.label === 'On Google'), 'the description staging changed is the version\'s: ' + JSON.stringify(shared.lost))
  await patchSite({ meta_title: 'Zqh C' })
  assert.ok((await ok(owner.get(URL_TS + '/publishes/' + va.id))).lost.some(c => c.label === 'On Google'), 'a title staging changed since is overwritten')

  await patchSite({ meta_title: null, meta_description: 'Zqh site words.', home_blocks: base })
  await setConfig({ page_blocks: null })
  await publish()
})

test('a live page staging only hid is listed as hidden, not as a draft, when the version\'s words differ', async () => {
  const make = await ok(owner.post('/api/website/pages', { slug: 'zqh-hid', title: 'Zqh hid', kind: 'page', is_published: true, meta_description: 'd', blocks: [text('zqh-hid', 'Zqh v1')] }))
  const v1 = (await publish()).publish
  await ok(owner.patch('/api/website/pages/' + make.id, { blocks: [text('zqh-hid', 'Zqh v2')] }))
  await publish()
  // Hidden as the live site has it, no edits.
  await ok(owner.patch('/api/website/pages/' + make.id, { is_published: false }))
  const pre = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  assert.deepEqual(pre.lost.filter(c => /"Zqh hid"/.test(c.label)), [{ label: 'Page "Zqh hid" hidden', kind: 'removed' }])
  // With words of its own as well, its work is replaced: a draft.
  await ok(owner.patch('/api/website/pages/' + make.id, { blocks: [text('zqh-hid', 'Zqh v3 DRAFT')] }))
  const worked = await ok(owner.get(URL_TS + '/publishes/' + v1.id))
  assert.deepEqual(worked.lost.filter(c => /"Zqh hid"/.test(c.label)), [{ label: 'Page "Zqh hid"', kind: 'draft' }])
  await ok(owner.delete('/api/website/pages/' + make.id))
  await publish()
})

test('a location\'s own-look pictures count as missing only while it uses its own look after the roll back', async () => {
  const setConfig = body => ok(owner.patch('/api/website/config?venue_id=' + W, body))
  const og = '/uploads/' + ids.a + '/website/zqh-loc-og-gone.jpg'
  const homeLook = pre => pre.check.warnings.filter(w => w.code === 'missing_file' && !w.block_id && w.place?.label === 'Home page')
  // Its own look off: the picture is written and shown nowhere.
  await setConfig({ use_brand_override: false, og_image_url: og })
  const off = (await publish()).publish
  await setConfig({ og_image_url: null })
  await publish()
  const pre = await ok(owner.get(URL_TS + '/publishes/' + off.id + '?brand=true'))
  assert.ok(!pre.missing_files.urls.includes(og), 'not counted: ' + JSON.stringify(pre.missing_files))
  assert.deepEqual(homeLook(pre), [], 'no warning on Home')
  // Its own look on in the version: it shows, so it counts.
  await setConfig({ use_brand_override: true, og_image_url: og })
  const on = (await publish()).publish
  await setConfig({ use_brand_override: false, og_image_url: null })
  await publish()
  const shown = await ok(owner.get(URL_TS + '/publishes/' + on.id + '?brand=true'))
  assert.ok(shown.missing_files.urls.includes(og), 'counted')
  assert.equal(homeLook(shown).length, 1)
  // Unticked, the location keeps its own look and pictures: never counted.
  const unticked = await ok(owner.get(URL_TS + '/publishes/' + on.id))
  assert.ok(!unticked.missing_files.urls.includes(og))
})

test('permissions: View lists History and previews; only Manage rolls back; another group\'s version is not found', async () => {
  const list = await ok(viewer.get(URL_TS + '/publishes'))
  assert.ok(list.length)
  const id = list[1].id
  await ok(viewer.get(URL_TS + '/publishes/' + id))
  assert.equal((await viewer.post(URL_TS + '/publishes/' + id + '/restore', {})).status, 403)
  assert.equal((await viewer.post(URL_TS + '/publishes/' + id + '/put-live', { accept_errors: true })).status, 403)
  assert.equal((await viewer.post(URL_TS + '/publish', { accept_errors: true })).status, 403)

  for (const [method, url] of [['get', ''], ['post', '/restore'], ['post', '/put-live']]) {
    const r = await owner[method](URL_TS + '/publishes/' + theirPublish.id + url, method === 'post' ? { accept_errors: true } : undefined)
    assert.equal(r.status, 404, method + ' ' + url)
  }
  assert.equal((await owner.get(URL_TS + '/publishes/not-an-id')).status, 400)
  assert.equal((await owner.post(URL_TS + '/override-staging', {})).status, 404, 'Override staging is gone: Copy to staging on the Live row')
})
