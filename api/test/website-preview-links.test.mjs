// Website S3 part 3 (docs/WEBSITE_BUILDER.md S3, migration 341): preview
// links to share, and Show changes.
//   A link shows one fixed copy (a History version, or a frozen copy of what
//   Publish would put live) on the site's own preview address,
//   preview-{slug}.{root}, to anyone who has it: shown once, kept as its
//   sha256; ?preview= sets a cookie and sends the visitor on without the
//   token; the cookie serves every page of the copy. Never staging, never the
//   live site, never a custom domain, never the JSON site API. Not indexed,
//   not stored, no referrer, no analytics, no cookie banner; live blocks
//   switched off; guest-only pages not available; every other route not
//   found. Ended and stopped links say so (410) and clear the cookie.
//   A token is one of this address's site's or nothing.
//   A version is laid over the live copy, never over staging.
//   auth and login are kept for sign-in: never an address, never a site.
//   The staging sign-in sends back to a page of the site only.
//   A password change keeps links; an address change stops them all.
//   History keeps a version off the 10 while a link shows it, then the
//   tidying removes it a day after the link ends; History's routes refuse it
//   meanwhile (one rule for History, historyIds()).
//   Show changes: one page's blocks, live against what Publish would put live.
//   The Publish window's words: a link's end or a scheduled publish ahead
//   reads as its day, and a page's address joins a site's either way.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { resolveSiteHost } from '../src/routes/siteRenderer.js'
import { whenLabel, pageAddress } from '../../admin/src/components/website-builder/publishWords.js'

const ROOT = env.PUBLIC_ROOT_DOMAIN
const LIVE = 'zqx-site.' + ROOT
const STAGING = 'staging-zqx-site.' + ROOT
const PREVIEW = 'preview-zqx-site.' + ROOT
const THEIR_PREVIEW = 'preview-yyc-site.' + ROOT
const DOMAIN = 'zqp-preview.example'
const URL_TS = '/api/website/tenant-site'
const TRACKING = /googletagmanager|gtag\(|dataLayer|fbq\(|fbevents|facebook\.com\/tr/
const DAY = 86400

let ids, owner, viewer, other, W, otherVenue, v1, v2, theirPublish

async function page(url, { host = PREVIEW, cookie = null, method = 'GET' } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, host, ...(cookie ? { cookie: 'mcrn_preview=' + cookie } : {}) },
  })
  return { status: res.statusCode, body: res.body, headers: res.headers }
}
const sha = t => createHash('sha256').update(t).digest('hex')
const tokenOf = url => new URL(url).searchParams.get('preview')
const text = (id, words) => ({ id, type: 'text', data: { html: '<p>' + words + '</p>' } })
const publish = () => ok(owner.post(URL_TS + '/publish', { accept_errors: true }))
const patchSite = body => ok(owner.patch(URL_TS, body))
const makeLink = (body, who = owner) => who.post(URL_TS + '/preview-links', body)
const links = (who = owner) => ok(who.get(URL_TS + '/preview-links'))
const cookieSet = res => [].concat(res.headers['set-cookie'] || []).join('\n')

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  W = filled.ids.venue
  const theirs = await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  assert.deepEqual(theirs.failed, [], 'fixtures for B')
  otherVenue = theirs.ids.venue
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  other = as(B.owner, ids.b)
  theirPublish = (await ok(other.get(URL_TS + '/publishes')))[0]
  const roles = await ok(owner.get('/api/access/roles'))
  const role = roles.find(r => r.key === 'viewer')
  await ok(owner.patch('/api/access/roles/' + role.id, { permissions: { ...role.permissions, website: 'view' } }))

  // Analytics and the cookie banner on, a verified custom domain, staging
  // with no password (so a test can open it).
  await patchSite({ is_published: true, ga4_measurement_id: 'G-ZQPLIVE1', fb_pixel_id: '7770005555', cookies_banner_enabled: true })
  await sql`UPDATE tenant_site SET custom_domain = ${DOMAIN}, custom_domain_verified = true WHERE tenant_id = ${ids.a}`
  await ok(owner.put(URL_TS + '/staging-access', { password: null }))

  // Version one, version two (live), then staging's own words.
  const home = blocks => [...blocks,
    { id: 'zqp-order', type: 'online_ordering', data: { heading: 'Zqp Order here' } },
    { id: 'zqp-book', type: 'reservations_widget', data: { heading: 'Zqp Book a table' } },
  ]
  await patchSite({ meta_description: 'Zqp first description', home_blocks: home([text('zqp-words', 'Zqp version one words')]) })
  v1 = (await publish()).publish
  await patchSite({ meta_description: 'Zqp live description', home_blocks: home([text('zqp-words', 'Zqp version two words')]) })
  v2 = (await publish()).publish
  await patchSite({ meta_description: 'Zqp staging description', home_blocks: home([text('zqp-words', 'Zqp staging words')]) })
})
after(closeApp)

test('a link is shown once: its token and fingerprint never come back', async () => {
  const res = await makeLink({ publish_id: v1.id, label: 'Zqp For Sarah', days: 7 })
  assert.equal(res.status, 201, res.body)
  const link = res.json
  assert.ok(link.url.startsWith(env.PUBLIC_SITE_SCHEME + '://' + PREVIEW + '/?preview='), link.url)
  const token = tokenOf(link.url)
  assert.match(token, /^[A-Za-z0-9_-]{32}$/)
  assert.equal(link.hint, token.slice(-4))
  assert.equal(link.own, false)

  const list = await links()
  assert.equal(list.slug, 'zqx-site')
  assert.equal(list.can_share, true)
  assert.equal(list.origin, env.PUBLIC_SITE_SCHEME + '://' + PREVIEW)
  const row = list.links.find(l => l.id === link.id)
  assert.equal(row.label, 'Zqp For Sarah')
  assert.equal(row.shows, 'version')
  assert.equal(row.publish_id, v1.id)
  assert.equal(row.in_history, true)
  assert.equal(row.state, 'live')
  assert.equal(row.created_by, A.owner + '@test.local')
  const listed = JSON.stringify(list)
  assert.ok(!listed.includes(token) && !listed.includes(sha(token)), 'never the token or its fingerprint')

  const [stored] = await sql`
    SELECT token_hash, token_hint, (ends_at - created_at) = interval '7 days' AS seven
      FROM website_preview_links WHERE id = ${link.id}`
  assert.equal(stored.token_hash, sha(token), 'only the fingerprint is kept')
  assert.equal(stored.token_hint, token.slice(-4))
  assert.equal(stored.seven, true, 'ends 7 days on, by the database clock')
  const [{ anywhere }] = await sql`SELECT count(*)::int AS anywhere FROM website_preview_links WHERE row_to_json(website_preview_links)::text LIKE ${'%' + token + '%'}`
  assert.equal(anywhere, 0, 'the token itself is stored nowhere')
})

test('opening the link sets the cookie and moves on without the token; the cookie serves the version, not live or staging', async () => {
  const token = tokenOf((await ok(makeLink({ publish_id: v1.id }))).url)

  const opened = await page('/?preview=' + token)
  assert.equal(opened.status, 302)
  assert.equal(opened.headers.location, '/')
  const set = cookieSet(opened)
  assert.match(set, new RegExp('^mcrn_preview=' + token + '; Path=/; Max-Age=(\\d+); HttpOnly; SameSite=Lax'))
  const maxAge = Number(/Max-Age=(\d+)/.exec(set)[1])
  assert.ok(maxAge > 7 * DAY - 120 && maxAge <= 7 * DAY, 'the cookie ends with the link: ' + maxAge)
  assert.doesNotMatch(set, /Domain=/i, 'host-only')
  assert.equal(opened.headers['referrer-policy'], 'no-referrer')

  const deeper = await page('/p/zqx-about?x=1&preview=' + token)
  assert.equal(deeper.status, 302)
  assert.equal(deeper.headers.location, '/p/zqx-about?x=1', 'the same page, the token taken off')

  const res = await page('/', { cookie: token })
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.match(res.body, /Zqp version one words/)
  assert.doesNotMatch(res.body, /Zqp version two words|Zqp staging words/)
  assert.match(res.body, /Zqp first description/)
  assert.match(res.body, /data-preview-band/)
  assert.match(res.body, /Preview of the version from \d{1,2} [A-Z][a-z]{2}, \d\d:\d\d\./)
  assert.match(res.body, /Not the live site\. Menus, opening hours and prices are as they are today\./)
  assert.match(res.body, /This link ends \d{1,2} [A-Z][a-z]{2}/)
  assert.doesNotMatch(res.body, /Zqp For Sarah/, 'never the label')
  assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(res.headers['referrer-policy'], 'no-referrer')
  assert.match(res.body, /<meta name="robots" content="noindex, nofollow"/)
  assert.doesNotMatch(res.body, TRACKING, 'no analytics')
  assert.doesNotMatch(res.body, /mc-cookie-banner/, 'no cookie banner')
  // Live blocks are shown switched off.
  assert.match(res.body, /data-preview-off="online_ordering"[\s\S]*Zqp Order here[\s\S]*Not available in a preview/)
  assert.match(res.body, /data-preview-off="reservations_widget"/)
  assert.doesNotMatch(res.body, /\/reservations\//, 'no booking widget frame')

  const live = await page('/', { host: LIVE })
  assert.match(live.body, /Zqp version two words/)
  assert.doesNotMatch(live.body, /data-preview-band|data-preview-off/)
  assert.match(live.body, TRACKING, 'the live site still counts visits')
  const staging = await page('/', { host: STAGING })
  assert.match(staging.body, /Zqp staging words/)
})

test('every route on a preview address: pages show the copy, guest-only pages are not available, the rest is not found', async () => {
  const token = tokenOf((await ok(makeLink({ publish_id: v1.id }))).url)
  const venue = (await sql`SELECT slug FROM venues WHERE id = ${W}`)[0].slug
  const PAGES = ['/', '/locations', '/locations/' + venue, '/locations/' + venue + '/menu', '/menu', '/p/zqx-about',
    '/order', '/locations/' + venue + '/order', '/loyalty', '/vouchers']
  for (const url of PAGES) {
    const res = await page(url, { cookie: token })
    assert.equal(res.status, 200, url + ' ' + res.body.slice(0, 300))
    assert.match(res.body, /data-preview-band/, url)
    assert.equal(res.headers['cache-control'], 'no-store', url)
    assert.doesNotMatch(res.body, TRACKING, url)
  }
  const loyalty = await page('/loyalty', { cookie: token })
  assert.match(loyalty.body, /data-preview-off="loyalty_card"/)
  assert.doesNotMatch(loyalty.body, /manifest\.webmanifest/, 'not installable in a preview')
  assert.match((await page('/order', { cookie: token })).body, /data-preview-off="online_ordering"/)
  assert.match((await page('/vouchers', { cookie: token })).body, /data-preview-off="voucher_shop"/)

  for (const url of ['/order/status/' + randomUUID(), '/v/zqp-token', '/v/zqp-token/print', '/loyalty/c/zqp-token',
    '/loyalty/manifest.webmanifest', '/loyalty/sw.js']) {
    const res = await page(url, { cookie: token })
    assert.equal(res.status, 404, url)
    assert.match(res.body, /Not available in a preview/, url)
  }
  for (const url of ['/sitemap.xml', '/llms.txt', '/bimi.svg', '/.well-known/bimi.svg', '/_preview/block?t=x', '/reservations/' + W,
    '/reservations/tenant/' + ids.a]) {
    const res = await page(url, { cookie: token })
    assert.equal(res.status, 404, url)
    assert.doesNotMatch(res.body, /Zqp version|Zqx/, url)
  }
  assert.equal((await page('/_staging/login', { cookie: token, method: 'POST' })).status, 404)

  // robots.txt answers with no link at all, and disallows everything.
  const robots = await page('/robots.txt')
  assert.equal(robots.status, 200)
  assert.equal(robots.body, 'User-agent: *\nDisallow: /\n')
  assert.equal(robots.headers['x-robots-tag'], 'noindex, nofollow')
})

test('with no link, or another site\'s, the preview address shows nothing; a link works nowhere but its own preview address', async () => {
  const token = tokenOf((await ok(makeLink({ publish_id: v1.id }))).url)
  const theirs = tokenOf((await ok(makeLink({ publish_id: theirPublish.id }, other))).url)
  assert.ok(theirs)

  for (const [url, cookie] of [['/', null], ['/?preview=nonsense', null], ['/?preview=' + 'x'.repeat(32), null],
    ['/?preview=' + theirs, null], ['/', theirs], ['/locations', theirs]]) {
    const res = await page(url, { cookie })
    assert.equal(res.status, 404, url + ' ' + cookie)
    assert.doesNotMatch(res.body, /Zqp|Yyc|Zqx/, url)
  }
  // A cookie holding another site's link is cleared.
  assert.match(cookieSet(await page('/', { cookie: theirs })), /^mcrn_preview=; Path=\/; Max-Age=0/)
  // Theirs opens on their address; ours doesn't.
  assert.equal((await page('/', { host: THEIR_PREVIEW, cookie: theirs })).status, 200)
  const ours = await page('/?preview=' + token, { host: THEIR_PREVIEW })
  assert.equal(ours.status, 404)
  assert.doesNotMatch(ours.body, /Zqp|Zqx/)

  // The live site, staging, a custom domain and the JSON site API never show a preview.
  for (const host of [LIVE, DOMAIN]) {
    for (const [url, cookie] of [['/?preview=' + token, null], ['/', token]]) {
      const res = await page(url, { host, cookie })
      assert.equal(res.status, 200, host + url)
      assert.match(res.body, /Zqp version two words/, host + url)
      assert.doesNotMatch(res.body, /data-preview-band|Zqp version one words/, host + url)
      assert.equal(res.headers['set-cookie'], undefined, host + url)
    }
  }
  const staging = await page('/?preview=' + token, { host: STAGING, cookie: token })
  assert.doesNotMatch(staging.body, /Zqp version one words|data-preview-band/)
  const json = await page('/api/site/zqx-site', { host: 'localhost', cookie: token })
  assert.equal(json.status, 200)
  assert.doesNotMatch(json.body, /Zqp version one words/)
  assert.match(json.body, /Zqp version two words/)

  assert.equal(resolveSiteHost(PREVIEW).isPreview, true)
  assert.equal(resolveSiteHost(PREVIEW).slug, 'zqx-site')
  assert.equal(resolveSiteHost(LIVE).isPreview, false)
  assert.equal(resolveSiteHost('preview-' + DOMAIN).isPreview, false, 'never a custom domain')
  assert.equal(resolveSiteHost('preview-preview-zqx.' + ROOT), null)
  assert.equal(resolveSiteHost('preview-staging-zqx.' + ROOT), null)
  assert.equal(resolveSiteHost('preview-www.' + ROOT), null)
})

test('a version is laid over the live copy, never over staging', async () => {
  const token = tokenOf((await ok(makeLink({ publish_id: v1.id }))).url)
  // A version saved before a setting existed: the live copy's value shows,
  // never staging's.
  await sql`UPDATE website_publishes SET snapshot = snapshot #- '{tenant_site,meta_description}' WHERE id = ${v1.id}`
  try {
    const res = await page('/', { cookie: token })
    assert.equal(res.status, 200)
    assert.match(res.body, /Zqp live description/)
    assert.doesNotMatch(res.body, /Zqp staging description|Zqp first description/)
  } finally {
    await sql`UPDATE website_publishes SET snapshot = jsonb_set(snapshot, '{tenant_site,meta_description}', '"Zqp first description"') WHERE id = ${v1.id}`
  }
  // A page made on staging since is not in the version.
  await ok(owner.post('/api/website/pages', { slug: 'zqp-staging-only', title: 'Zqp Staging only', kind: 'page', is_published: true, blocks: [] }))
  assert.equal((await page('/p/zqp-staging-only', { cookie: token })).status, 404)
  assert.equal((await page('/p/zqp-staging-only', { host: STAGING })).status, 200)
})

test('a frozen copy is what Publish would put live when the link was made, and stays so', async () => {
  const res = await makeLink({ publish_id: null, label: 'Zqp Frozen' })
  assert.equal(res.status, 201, res.body)
  const token = tokenOf(res.json.url)
  const [row] = await sql`
    SELECT wp.kind, wp.how, wp.by_name FROM website_preview_links pl JOIN website_publishes wp ON wp.id = pl.publish_id
     WHERE pl.id = ${res.json.id}`
  assert.deepEqual({ ...row }, { kind: 'frozen', how: 'frozen', by_name: A.owner + '@test.local' })
  await ok(owner.post('/api/website/pages', { slug: 'zqp-draft-page', title: 'Zqp Draft page', kind: 'page', is_published: false, blocks: [] }))

  await patchSite({ home_blocks: [text('zqp-words', 'Zqp later words')] })
  const shown = await page('/', { cookie: token })
  assert.equal(shown.status, 200)
  assert.match(shown.body, /Zqp staging words/, 'staging as Publish would have put it live then')
  assert.doesNotMatch(shown.body, /Zqp later words/, 'later edits don\'t change it')
  assert.match(shown.body, /Preview of what Publish would put live, as it was on /)
  assert.equal((await page('/p/zqp-draft-page', { cookie: token })).status, 404, 'a page not marked Published is not in it')

  const list = await links()
  const listed = list.links.find(l => l.id === res.json.id)
  assert.equal(listed.shows, 'frozen')
  assert.equal(listed.publish_id, null)
  assert.ok(!(await ok(owner.get(URL_TS + '/publishes'))).some(p => p.id === row.id), 'never in History')
})

test('stopped and ended links say so, clear the cookie, and stay stopped', async () => {
  const stopped = await ok(makeLink({ publish_id: v1.id }))
  const ended = await ok(makeLink({ publish_id: v1.id }))
  const stopToken = tokenOf(stopped.url), endToken = tokenOf(ended.url)
  assert.equal((await page('/', { cookie: stopToken })).status, 200)

  const after = await ok(owner.post(URL_TS + '/preview-links/' + stopped.id + '/stop'))
  assert.equal(after.state, 'stopped')
  assert.equal(after.stopped_by, A.owner + '@test.local')
  await sql`UPDATE website_preview_links SET ends_at = now() - interval '1 minute' WHERE id = ${ended.id}`

  for (const [url, cookie] of [['/', stopToken], ['/?preview=' + stopToken, null], ['/locations', endToken], ['/?preview=' + endToken, null]]) {
    const res = await page(url, { cookie })
    assert.equal(res.status, 410, url)
    assert.match(res.body, /This preview link has ended/)
    assert.doesNotMatch(res.body, /Zqp version/)
    assert.match(cookieSet(res), /^mcrn_preview=; Path=\/; Max-Age=0/, 'the cookie is cleared')
    assert.equal(res.headers['cache-control'], 'no-store')
  }
  const list = await links()
  assert.equal(list.links.find(l => l.id === stopped.id).state, 'stopped')
  assert.equal(list.links.find(l => l.id === ended.id).state, 'ended')

  // Stopping again changes nothing; a link that has ended isn't stopped.
  const [was] = await sql`SELECT stopped_at FROM website_preview_links WHERE id = ${stopped.id}`
  await ok(owner.post(URL_TS + '/preview-links/' + stopped.id + '/stop'))
  const [now] = await sql`SELECT stopped_at FROM website_preview_links WHERE id = ${stopped.id}`
  assert.equal(now.stopped_at.getTime(), was.stopped_at.getTime())
  assert.equal((await ok(owner.post(URL_TS + '/preview-links/' + ended.id + '/stop'))).state, 'ended')

  // Someone's own 1-hour Preview from History: listed only while it runs.
  const own = await makeLink({ publish_id: v1.id, own: true })
  assert.equal(own.status, 201)
  assert.equal(own.json.own, true)
  const [{ hour }] = await sql`SELECT (ends_at - created_at) = interval '1 hour' AS hour FROM website_preview_links WHERE id = ${own.json.id}`
  assert.equal(hour, true)
  assert.ok((await links()).links.some(l => l.id === own.json.id))
  await sql`UPDATE website_preview_links SET ends_at = now() - interval '1 minute' WHERE id = ${own.json.id}`
  assert.ok(!(await links()).links.some(l => l.id === own.json.id), 'gone from the list once it ends')
})

test('permissions and ids: View lists, Manage makes and stops; another group\'s version or link is not found', async () => {
  const mine = await ok(makeLink({ publish_id: v1.id }))
  assert.equal((await viewer.get(URL_TS + '/preview-links')).status, 200)
  assert.equal((await makeLink({ publish_id: v1.id }, viewer)).status, 403)
  assert.equal((await viewer.post(URL_TS + '/preview-links/' + mine.id + '/stop')).status, 403)

  assert.equal((await makeLink({ publish_id: theirPublish.id })).status, 404, 'another group\'s version')
  assert.equal((await makeLink({ publish_id: randomUUID() })).status, 404)
  const [frozen] = await sql`SELECT id FROM website_publishes WHERE tenant_id = ${ids.a} AND kind = 'frozen' LIMIT 1`
  assert.equal((await makeLink({ publish_id: frozen.id })).status, 404, 'a frozen copy is not a History version')
  assert.equal((await makeLink({ publish_id: v1.id, days: 3 })).status, 400)
  assert.equal((await makeLink({ publish_id: v1.id, label: 'x'.repeat(81) })).status, 400)

  const theirLink = (await ok(other.get(URL_TS + '/preview-links'))).links[0]
  assert.ok(theirLink)
  assert.equal((await owner.post(URL_TS + '/preview-links/' + theirLink.id + '/stop')).status, 404)
  assert.equal((await other.post(URL_TS + '/preview-links/' + mine.id + '/stop')).status, 404)
  const [still] = await sql`SELECT stopped_at FROM website_preview_links WHERE id = ${mine.id}`
  assert.equal(still.stopped_at, null, 'another group can\'t stop ours')
  assert.ok(!(await ok(other.get(URL_TS + '/preview-links'))).links.some(l => l.id === mine.id))

  // A site with no address can't have preview links.
  await sql`UPDATE tenant_site SET subdomain_slug = NULL WHERE tenant_id = ${ids.b}`
  try {
    const none = await makeLink({ publish_id: theirPublish.id }, other)
    assert.equal(none.status, 422)
    assert.equal((await ok(other.get(URL_TS + '/preview-links'))).can_share, false)
  } finally {
    await sql`UPDATE tenant_site SET subdomain_slug = 'yyc-site' WHERE tenant_id = ${ids.b}`
  }
})

test('addresses: preview- is reserved and an address must leave room for its preview address', async () => {
  for (const [slug, reason] of [['preview-zqp', /kept for preview links/], ['x'.repeat(56), /55 characters at most/]]) {
    assert.equal((await owner.patch(URL_TS, { subdomain_slug: slug })).status, 400, slug)
    const check = await owner.get(URL_TS + '/slug-available?slug=' + slug)
    assert.equal(check.status, 400, slug)
    assert.match(check.json.error, reason, slug)
  }
  assert.equal((await ok(owner.get(URL_TS + '/slug-available?slug=' + 'x'.repeat(55)))).available, true)
  await assert.rejects(sql`UPDATE tenant_site SET subdomain_slug = 'preview-zqp' WHERE tenant_id = ${ids.a}`, /tenant_site_slug_not_preview_prefix/)
  // Checked on every row, not NOT VALID: a site already called preview-...
  // stops migration 341 instead of losing its live address without a word.
  const [check] = await sql`SELECT convalidated FROM pg_constraint WHERE conname = 'tenant_site_slug_not_preview_prefix'`
  assert.equal(check.convalidated, true)
})

// auth. is the planned Auth0 custom domain and login. the Cognito plan's
// sign-in domain: no group may take either as its site's address, and a
// request to either (or its staging and preview addresses) is never drawn
// as a group's site, even from a row that holds the name.
const siteSlug = async () => (await sql`SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${ids.a}`)[0].subdomain_slug

test('addresses: auth and login are kept for sign-in', async () => {
  const was = await siteSlug()
  try {
    for (const slug of ['auth', 'login']) {
      // The reason is what the Domain section shows: the save's field issue
      // (the Save bar) and the check's own error (under the field as it is
      // typed). A plain string schema's refusal used to reach the check's
      // answer as { error: 'Validation error', issues: {} }, with no reason.
      const save = await owner.patch(URL_TS, { subdomain_slug: slug })
      assert.equal(save.status, 400, slug)
      assert.deepEqual(save.json.issues.subdomain_slug, ['Macaroonie keeps that address for itself. Try another'], slug)
      const check = await owner.get(URL_TS + '/slug-available?slug=' + slug)
      assert.equal(check.status, 400, slug)
      assert.equal(check.json.error, 'Macaroonie keeps that address for itself. Try another', slug)
    }
  } finally {
    await sql`UPDATE tenant_site SET subdomain_slug = ${was} WHERE tenant_id = ${ids.a}`
  }
})

test('auth. and login. are never a group\'s site, even from a row that holds the name', async () => {
  for (const slug of ['auth', 'login']) {
    for (const host of [slug, 'staging-' + slug, 'preview-' + slug]) {
      assert.equal(resolveSiteHost(host + '.' + ROOT), null, host)
    }
  }
  const was = await siteSlug()
  try {
    for (const slug of ['auth', 'login']) {
      await sql`UPDATE tenant_site SET subdomain_slug = ${slug} WHERE tenant_id = ${ids.a}`
      for (const host of [slug, 'staging-' + slug]) {
        const res = await page('/', { host: host + '.' + ROOT })
        assert.equal(res.status, 404, host)
        assert.doesNotMatch(res.body, /Zqp/, host)
      }
    }
  } finally {
    await sql`UPDATE tenant_site SET subdomain_slug = ${was} WHERE tenant_id = ${ids.a}`
  }
  assert.match((await page('/', { host: LIVE })).body, /Zqp version two words/, 'the site is back on its own address')
})

test('a password change keeps links; an address change stops them all', async () => {
  const token = tokenOf((await ok(makeLink({ publish_id: v1.id }))).url)
  await ok(owner.put(URL_TS + '/staging-access', { password: 'zqp-secret-1' }))
  assert.equal((await page('/', { cookie: token })).status, 200, 'a new staging password')
  await ok(owner.put(URL_TS + '/staging-access', { password: null }))
  assert.equal((await page('/', { cookie: token })).status, 200, 'no staging password')

  const unchanged = await patchSite({ subdomain_slug: 'zqx-site', meta_title: 'Zqp same address' })
  assert.equal(unchanged.stopped_previews, undefined, 'the same address stops nothing')
  assert.equal((await page('/', { cookie: token })).status, 200)

  const running = (await links()).links.filter(l => l.state === 'live').length
  const moved = await patchSite({ subdomain_slug: 'zqp-moved' })
  try {
    assert.equal(moved.stopped_previews, running)
    assert.ok(running > 0)
    assert.ok((await links()).links.every(l => l.state !== 'live'), 'every link stopped')
    assert.equal((await page('/', { host: 'preview-zqp-moved.' + ROOT, cookie: token })).status, 410)
    assert.equal((await page('/', { cookie: token })).status, 404, 'the old address is no one\'s')
  } finally {
    await patchSite({ subdomain_slug: 'zqx-site' })
  }
})

// The staging sign-in sends back to a page of the site only: next is read
// as the browser reads the Location (sameOriginPath()), so a tab or a new
// line inside can't make //host of it (18 Dec 2026, security batch fix round).
test('the staging sign-in sends back only to a page of the site', async () => {
  const app = await getApp()
  const login = (next, { host = STAGING, password } = {}) => app.inject({
    method: 'POST', url: '/_staging/login',
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, host, 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ next, ...(password ? { password } : {}) }).toString(),
  })
  const away = ['/\t/zqp-evil.example/phish', '/\n/zqp-evil.example', '/\r/zqp-evil.example', '//zqp-evil.example',
    '/\\zqp-evil.example', 'https://zqp-evil.example/']
  for (const next of away) {
    const res = await login(next)
    assert.equal(res.statusCode, 303, JSON.stringify(next))
    assert.equal(res.headers.location, '/', JSON.stringify(next))
  }
  assert.equal((await login('/p/zqp-menu?x=1')).headers.location, '/p/zqp-menu?x=1', 'a page of the site')
  assert.equal((await login('/.//zqp-evil.example')).headers.location, '/zqp-evil.example', 'a path that looks like a host stays on this one')
  // A staging address no group owns redirects at once, the same way.
  const nobody = await login('/\t/zqp-evil.example', { host: 'staging-zqp-nobody.' + ROOT })
  assert.equal(nobody.statusCode, 303)
  assert.equal(nobody.headers.location, '/')
  // With a password: the page asks again holding a safe next only, and the right password goes home.
  await ok(owner.put(URL_TS + '/staging-access', { password: 'zqp-secret-2' }))
  try {
    const wrong = await login('/\t/zqp-evil.example', { password: 'zqp-not-it' })
    assert.equal(wrong.statusCode, 401)
    assert.doesNotMatch(wrong.body, /zqp-evil/)
    const right = await login('/\t/zqp-evil.example', { password: 'zqp-secret-2' })
    assert.equal(right.statusCode, 303)
    assert.equal(right.headers.location, '/')
  } finally {
    await ok(owner.put(URL_TS + '/staging-access', { password: null }))
  }
})

test('History keeps a version off the 10 while a link shows it, and the tidying removes it a day after the link ends', async () => {
  const link = await ok(makeLink({ publish_id: v1.id }))
  const token = tokenOf(link.url)
  for (let i = 1; i <= 10; i++) {
    await patchSite({ meta_title: 'Zqp title ' + i })
    await publish()
  }
  const history = await ok(owner.get(URL_TS + '/publishes'))
  assert.equal(history.length, 10)
  assert.ok(!history.some(p => p.id === v1.id), 'off History')
  assert.equal((await sql`SELECT 1 FROM website_publishes WHERE id = ${v1.id}`).length, 1, 'kept for its link')
  assert.equal((await links()).links.find(l => l.id === link.id).in_history, false)
  const res = await page('/', { cookie: token })
  assert.equal(res.status, 200)
  assert.match(res.body, /Zqp version one words/, 'the link still shows it')
  assert.equal((await makeLink({ publish_id: v1.id })).status, 404, 'no new link to a version off History')
  // History's routes refuse it too: the link keeps its copy, not its place in History.
  assert.equal((await owner.get(URL_TS + '/publishes/' + v1.id + '?brand=false')).status, 404, 'its preview')
  assert.equal((await owner.post(URL_TS + '/publishes/' + v1.id + '/restore', {})).status, 404, 'Copy to staging')
  assert.equal((await owner.post(URL_TS + '/publishes/' + v1.id + '/put-live', { accept_errors: true })).status, 404, 'Put live now')
  const [liveNow] = await sql`SELECT live_publish_id FROM tenant_site WHERE tenant_id = ${ids.a}`
  assert.equal(liveNow.live_publish_id, history[0].id, 'nothing went live')

  // Every link to it ended or stopped over a day ago: the next tidy removes them and it.
  await sql`UPDATE website_preview_links SET ends_at = now() - interval '2 days' WHERE publish_id = ${v1.id} AND stopped_at IS NULL`
  await sql`UPDATE website_preview_links SET stopped_at = now() - interval '2 days' WHERE publish_id = ${v1.id} AND stopped_at IS NOT NULL`
  assert.equal((await page('/', { cookie: token })).status, 410, 'ended, until the tidy')
  await ok(makeLink({ publish_id: history[0].id }))
  assert.equal((await sql`SELECT 1 FROM website_publishes WHERE id = ${v1.id}`).length, 0, 'removed')
  assert.equal((await sql`SELECT 1 FROM website_preview_links WHERE publish_id = ${v1.id}`).length, 0)
  // Removed, it can't be told from a link cut short: the page says both, with the same advice.
  const gone = await page('/', { cookie: token })
  assert.equal(gone.status, 404, 'gone: not found')
  assert.match(gone.body, /This preview link has ended, or it isn't the whole link\./, 'still says it may have ended')
  assert.match(gone.body, /Ask whoever sent it for a new one/)
  assert.match(cookieSet(gone), /^mcrn_preview=; Path=\/; Max-Age=0/, 'the cookie is cleared')
  const byAddress = await page('/?preview=' + token)
  assert.equal(byAddress.status, 404)
  assert.match(byAddress.body, /has ended, or it isn't the whole link/)
  // A frozen copy goes with its last link.
  await sql`UPDATE website_preview_links pl SET ends_at = now() - interval '2 days'
             FROM website_publishes wp WHERE wp.id = pl.publish_id AND wp.kind = 'frozen' AND pl.tenant_id = ${ids.a}`
  await ok(makeLink({ publish_id: history[0].id }))
  assert.equal((await sql`SELECT 1 FROM website_publishes WHERE tenant_id = ${ids.a} AND kind = 'frozen'`).length, 0)
  // The other group's copies are untouched.
  assert.ok((await sql`SELECT 1 FROM website_publishes WHERE id = ${theirPublish.id}`).length)
})

test('Show changes: one page\'s blocks, live against what Publish would put live', async () => {
  await patchSite({ home_blocks: [text('zqc-a', 'A'), text('zqc-b', 'B'), text('zqc-c', 'C')] })
  const pg = await ok(owner.post('/api/website/pages', { slug: 'zqc-page', title: 'Zqc Page', kind: 'page', is_published: true, blocks: [text('zqc-p1', 'one'), text('zqc-p2', 'two')] }))
  await sql`UPDATE website_config SET page_blocks = ${sql.json([text('zqc-v1', 'one')])} WHERE venue_id = ${W}`
  await publish()

  await patchSite({ home_blocks: [text('zqc-c', 'C'), text('zqc-a', 'A'), text('zqc-b', 'B changed'), text('zqc-d', 'D')] })
  await ok(owner.patch('/api/website/pages/' + pg.id, { blocks: [text('zqc-p2', 'two')] }))
  await sql`UPDATE website_config SET page_blocks = ${sql.json([text('zqc-v1', 'one'), text('zqc-v2', 'two')])} WHERE venue_id = ${W}`

  const refs = (await ok(owner.get(URL_TS + '/publish-status'))).changes.map(c => c.ref).filter(Boolean)
  assert.ok(refs.includes('home'), JSON.stringify(refs))
  assert.ok(refs.includes('page:' + pg.id), JSON.stringify(refs))
  assert.ok(refs.includes('venue:' + W), JSON.stringify(refs))

  const home = await ok(viewer.get(URL_TS + '/publish-changes?ref=home'))
  assert.equal(home.label, 'Home page')
  assert.deepEqual(home.blocks.added.map(b => b.id), ['zqc-d'])
  assert.deepEqual(home.blocks.changed.map(b => b.id), ['zqc-b'])
  assert.deepEqual(home.blocks.moved.map(b => [b.id, b.dir]), [['zqc-c', 'up']])
  assert.equal(home.blocks.count, 3)
  assert.equal(home.live_path, '/')
  assert.equal(home.staging_path, '/')

  const one = await ok(owner.get(URL_TS + '/publish-changes?ref=page:' + pg.id))
  assert.equal(one.label, 'Page "Zqc Page"')
  assert.deepEqual(one.blocks.removed.map(b => b.id), ['zqc-p1'])
  assert.equal(one.live_path, '/p/zqc-page')
  assert.equal(one.staging_path, '/p/zqc-page')
  const place = await ok(owner.get(URL_TS + '/publish-changes?ref=venue:' + W))
  assert.match(place.label, /: its own page$/)
  assert.deepEqual(place.blocks.added.map(b => b.id), ['zqc-v2'])
  const [venue] = await sql`SELECT slug FROM venues WHERE id = ${W}`
  assert.equal(place.live_path, '/locations/' + venue.slug)

  // A location's new page: no live address yet; staging serves it (also as
  // a Draft), at its location's address. A page deleted since: no staging one.
  const fresh = await ok(owner.post('/api/website/pages?venue_id=' + W, { slug: 'zqc-new', title: 'Zqc New', kind: 'page', is_published: true, blocks: [text('zqc-n1', 'new')] }))
  const added = await ok(owner.get(URL_TS + '/publish-changes?ref=page:' + fresh.id))
  assert.equal(added.live_path, null)
  assert.equal(added.staging_path, '/locations/' + venue.slug + '/p/zqc-new')
  assert.deepEqual(added.blocks.added.map(b => b.id), ['zqc-n1'])
  await ok(owner.delete('/api/website/pages/' + pg.id))
  const gone = await ok(owner.get(URL_TS + '/publish-changes?ref=page:' + pg.id))
  assert.equal(gone.live_path, '/p/zqc-page')
  assert.equal(gone.staging_path, null)
  assert.deepEqual(gone.blocks.removed.map(b => b.id), ['zqc-p1', 'zqc-p2'])
  await ok(owner.delete('/api/website/pages/' + fresh.id))

  for (const ref of ['nope', 'page:nope', 'venue:', 'page:' + pg.id + 'x']) {
    assert.equal((await owner.get(URL_TS + '/publish-changes?ref=' + encodeURIComponent(ref))).status, 400, ref)
  }
  assert.equal((await owner.get(URL_TS + '/publish-changes')).status, 400)
  assert.equal((await owner.get(URL_TS + '/publish-changes?ref=venue:' + otherVenue)).status, 404, 'another group\'s location')
  assert.equal((await owner.get(URL_TS + '/publish-changes?ref=page:' + randomUUID())).status, 404)
  const theirPage = (await sql`SELECT id FROM website_pages WHERE tenant_id = ${ids.b} LIMIT 1`)[0]
  assert.equal((await owner.get(URL_TS + '/publish-changes?ref=page:' + theirPage.id)).status, 404, 'another group\'s page')
})

test('the Publish window\'s words: days ahead, and a page on a site\'s address', () => {
  const now = new Date(2026, 11, 6, 12, 0)
  assert.match(whenLabel(new Date(2026, 11, 6, 9, 30), now), /^Today 09:30$/)
  assert.match(whenLabel(new Date(2026, 11, 6, 18, 5), now), /^Today 18:05$/, 'later today')
  assert.match(whenLabel(new Date(2026, 11, 5, 9, 30), now), /^Yesterday 09:30$/)
  assert.match(whenLabel(new Date(2026, 11, 7, 12, 3), now), /^Tomorrow 12:03$/, 'a link ending tomorrow')
  assert.match(whenLabel(new Date(2026, 11, 13, 12, 3), now), /^13 Dec, 12:03$/, 'a 7-day link')
  assert.match(whenLabel(new Date(2027, 0, 5, 12, 3), now), /^5 Jan 2027, 12:03$/, 'a 30-day link into next year')
  assert.match(whenLabel(new Date(2026, 11, 8, 12, 1), now), /^8 Dec, 12:01$/, 'a scheduled publish')
  assert.match(whenLabel(new Date(2026, 11, 3, 9, 30), now), /^3 Dec, 09:30$/)

  for (const site of ['https://staging-zqx-site.example.com/', 'https://staging-zqx-site.example.com']) {
    assert.equal(pageAddress(site, '/p/zqs-about'), 'https://staging-zqx-site.example.com/p/zqs-about', site)
    assert.equal(pageAddress(site, '/'), 'https://staging-zqx-site.example.com/', site)
  }
  assert.equal(pageAddress('https://zqx-site.example.com', '/locations/ware'), 'https://zqx-site.example.com/locations/ware')
  assert.equal(pageAddress(null, '/p/x'), null)
  assert.equal(pageAddress('https://zqx-site.example.com/', null), null)
})
