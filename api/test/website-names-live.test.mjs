// Business names, pull request 2 (docs/BUSINESS_NAMES.md): the website reads
// the group's names live through the one rule (shared/businessNames.js,
// loadBusinessNames()), never the published copy (decision 3); the group has
// no Site name of its own (migration 338):
//   the header, footer, tab titles, search data and og:site_name show the
//     Brand name; a location with its own look shows its own name; a rename
//     shows at once, with nothing to publish
//   the footer's (c) line fills {year}, {brand} and {legal_name}, and the
//     company line shows the Settings > Your business details (decision 12);
//     a misspelt placeholder is refused in words
//   both booking widgets, llms.txt and the staging page use the same name
//   legal pages hold {brand} and {legal_name}, filled when shown and escaped
//     (decision 7); block text on them is filled too, on other pages it is
//     not; Make fresh copies clears their blocks, with the lock check
//   publishing never compares names, and Copy to staging (publish history)
//     never writes them (nor a dropped column a saved copy still names)
//   the check before publishing warns about a misspelt placeholder
// The (c) line's year is matched as any four digits: nothing here pins the
// clock.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

let ids, owner, admin, operator, W, soho

const LEGAL = 'Zqn Legal & Sons <Ltd>'
const LEGAL_HTML = 'Zqn Legal &amp; Sons &lt;Ltd&gt;'

async function page(url, sub = 'zqx-site') {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, host: sub + '.' + env.PUBLIC_ROOT_DOMAIN } })
  return { status: res.statusCode, body: res.body }
}
const publish = () => ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
const status = () => ok(owner.get('/api/website/tenant-site/publish-status'))
const title = body => (/<title>([^<]*)<\/title>/.exec(body) || [])[1]
const pageBySlug = async slug => (await sql`SELECT id, content, blocks, is_legal FROM website_pages WHERE tenant_id = ${ids.a} AND venue_id IS NULL AND slug = ${slug}`)[0]

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  W = filled.ids.venue
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  // An old header Brand text that nothing reads any more.
  await ok(owner.patch('/api/website/tenant-site', {
    is_published: true, meta_title: null, brand_name: 'Zqn Brand',
    header_config: { brand_text: 'Zqn Old Words' },
  }))
  await ok(owner.put('/api/business-details', {
    legal_name: LEGAL, privacy_email: 'privacy@zqn.test', company_number: '0123',
    registered_office: '1 High St\nLondon', newsletter_text: null,
  }))
  // Soho has its own look and its own name.
  soho = (await ok(owner.post('/api/venues', { name: 'Zqn Soho', slug: 'zqn-soho', timezone: 'Europe/London' }))).id
  await ok(owner.post('/api/website/config', { venue_id: soho }))
  await ok(owner.patch('/api/website/config?venue_id=' + soho, { use_brand_override: true, site_name: 'Zqn Soho Kitchen' }))
  // Operators get Website Manage: someone who edits the site but can't unlock.
  const roles = await ok(owner.get('/api/access/roles'))
  const role = roles.find(r => r.key === 'operator')
  await ok(owner.patch('/api/access/roles/' + role.id, { permissions: { ...role.permissions, website: 'manage' } }))
  await publish()
})
after(closeApp)

test('the home page names the group by its Brand name, with the legal name and company details in the footer', async () => {
  const home = await page('/')
  assert.equal(home.status, 200, home.body.slice(0, 300))
  assert.equal(title(home.body), 'Zqn Brand', 'no meta title: the website name')
  assert.match(home.body, /og:site_name"\s+content="Zqn Brand"/)
  assert.match(home.body, /"@type":\s*"Restaurant"[^}]*"name":\s*"Zqn Brand"/, 'the search data')
  assert.doesNotMatch(home.body, /Zqn Old Words|Thai House/, 'the header Brand text and the Account name are not read')
  assert.match(home.body, new RegExp('© \\d{4} ' + LEGAL_HTML + '\\.'), 'the default (c) line: the legal name, escaped')
  assert.match(home.body, new RegExp('<span class="company">' + LEGAL_HTML + '\\. Company number 0123\\. Registered office: 1 High St, London\\.</span>'))
})

test('a rename shows at once, with nothing to publish; a location with its own look shows its own name', async () => {
  await ok(owner.patch('/api/website/tenant-site', { brand_name: 'Zqn Brand Two' }))
  assert.equal((await status()).in_sync, true, 'a name is never waiting to publish')
  const home = await page('/')
  assert.equal(title(home.body), 'Zqn Brand Two')

  const ware = await page('/locations/zqx-ware')
  assert.equal(ware.status, 200, ware.body.slice(0, 300))
  assert.equal(title(ware.body), 'Zqx Ware – Zqn Brand Two', 'no look of its own: the Brand name')

  const own = await page('/locations/zqn-soho')
  assert.equal(own.status, 200, own.body.slice(0, 300))
  assert.equal(title(own.body), 'Zqn Soho – Zqn Soho Kitchen')
  assert.match(own.body, /class="[^"]*brand[^"]*"[^>]*>[\s\S]{0,400}Zqn Soho Kitchen/, 'the header shows its own name')

  await ok(owner.patch('/api/website/config?venue_id=' + soho, { site_name: 'Zqn Soho Two' }))
  assert.equal((await status()).in_sync, true)
  assert.equal(title((await page('/locations/zqn-soho')).body), 'Zqn Soho – Zqn Soho Two', 'read live')

  const group = await ok(owner.get('/api/website/names'))
  assert.deepEqual(group.website, { name: 'Zqn Brand Two', source: 'brand' })
  assert.deepEqual(group.legal, { name: LEGAL, source: 'legal' })
  assert.equal(group.account, 'Thai House')
  assert.deepEqual(group.details, { privacy_email: 'privacy@zqn.test', company_number: '0123', registered_office: '1 High St\nLondon' })
  const located = await ok(owner.get('/api/website/names?venue_id=' + soho))
  assert.deepEqual(located.website, { name: 'Zqn Soho Two', source: 'location' })
  assert.deepEqual((await ok(owner.get('/api/website/names?venue_id=' + W))).website, { name: 'Zqn Brand Two', source: 'brand' })
})

test('both booking widgets, llms.txt and the staging page use the same names', async () => {
  const venueWidget = await page('/reservations/' + soho)
  assert.equal(venueWidget.status, 200, venueWidget.body.slice(0, 300))
  assert.equal(title(venueWidget.body), 'Reservations — Zqn Soho Two')
  const groupWidget = await page('/reservations/tenant/' + ids.a)
  assert.equal(groupWidget.status, 200, groupWidget.body.slice(0, 300))
  assert.equal(title(groupWidget.body), 'Reservations — Zqn Brand Two')
  assert.doesNotMatch(groupWidget.body + venueWidget.body, /Thai House/)

  const llms = await page('/llms.txt')
  assert.equal(llms.status, 200)
  assert.match(llms.body, /^# Zqn Brand Two/m)

  const staging = await page('/', 'staging-zqx-site')
  assert.equal(staging.status, 401)
  assert.match(staging.body, /Zqn Brand Two/)
  assert.doesNotMatch(staging.body, /Thai House/)
})

test('the footer\'s (c) line: placeholders filled, a misspelt one refused in words wherever a footer is saved', async () => {
  const typo = await owner.patch('/api/website/tenant-site', { footer_config: { copyright_text: '© {year} {brnad}' } })
  assert.equal(typo.status, 422, typo.body)
  assert.equal(typo.json.code, 'name_placeholder')
  assert.match(typo.json.error, /\{brnad\}/)

  const footerBlock = text => ({ id: 'zqn-foot', type: 'footer', data: { copyright_text: text } })
  const inColumns = { id: 'zqn-cols', type: 'columns', data: { columns: [{ id: 'zqn-c1', blocks: [footerBlock('{legal_nme}')] }, { id: 'zqn-c2', blocks: [] }] } }
  assert.equal((await owner.patch('/api/website/tenant-site', { home_blocks: [inColumns] })).status, 422, 'a footer block inside columns')
  assert.equal((await owner.post('/api/website/pages', { slug: 'zqn-typo', title: 'Zqn typo', kind: 'page', blocks: [footerBlock('{Brand}')] })).status, 422, 'a page\'s footer block')
  assert.equal((await owner.patch('/api/website/config?venue_id=' + W, { page_blocks: [footerBlock('{year')] })).status, 200, 'an unclosed brace is no placeholder')
  await ok(owner.patch('/api/website/config?venue_id=' + W, { page_blocks: null }))

  await ok(owner.patch('/api/website/tenant-site', { footer_config: { copyright_text: '{brand} since 2019 & counting' } }))
  await publish()
  assert.match((await page('/')).body, /Zqn Brand Two since 2019 &amp; counting/)
  await ok(owner.patch('/api/website/tenant-site', { footer_config: {} }))
  await publish()
})

test('legal pages: placeholders filled when shown and escaped; block text filled on them only; fresh copies clear the blocks, with the lock check', async () => {
  const made = await ok(owner.post('/api/website/legal-pages', {}))
  assert.deepEqual(made.pages.map(p => p.status), ['created', 'created', 'created'])
  const privacy = await pageBySlug('privacy')
  assert.equal(privacy.is_legal, true)
  assert.match(privacy.content, /\{legal_name\}/, 'stored with the placeholder, not the name')
  assert.match(privacy.content, /privacy@zqn\.test/)
  assert.match(privacy.content, /registered with number 0123, registered office 1 High St, London/)
  await publish()

  const shown = await page('/p/privacy')
  assert.equal(shown.status, 200, shown.body.slice(0, 300))
  assert.ok(shown.body.includes(LEGAL_HTML), 'the legal name, escaped')
  assert.doesNotMatch(shown.body, /\{legal_name\}|\{brand\}|Zqn Legal & Sons <Ltd>/)

  // Rebuilt in the page builder: its block text is filled; another page's is not.
  const text = (id, html, extra = {}) => ({ id, type: 'text', data: { html }, ...extra })
  await ok(owner.patch('/api/website/pages/' + privacy.id, { blocks: [text('zqn-t1', '<p>{brand} looks after you.</p>', { locked: true })] }))
  await ok(owner.post('/api/website/pages', { slug: 'zqn-about', title: 'Zqn about', kind: 'page', is_published: true, blocks: [text('zqn-t2', '<p>{brand} as typed</p>')] }))
  await publish()
  assert.match((await page('/p/privacy')).body, /Zqn Brand Two looks after you\./)
  assert.match((await page('/p/zqn-about')).body, /\{brand\} as typed/, 'not a legal page: left as typed')

  assert.deepEqual((await ok(owner.post('/api/website/legal-pages', {}))).pages.map(p => p.status), ['exists', 'exists', 'exists'])
  const refused = await operator.post('/api/website/legal-pages', { fresh: true })
  assert.equal(refused.status, 403, refused.body)
  assert.equal(refused.json.code, 'locked_blocks')
  assert.deepEqual(refused.json.locked_ids, ['zqn-t1'])
  assert.ok((await pageBySlug('privacy')).blocks?.length, 'nothing changed')

  await sql`UPDATE website_pages SET content = '<p>Zqn edited</p>' WHERE id = ${privacy.id}`
  const fresh = await ok(admin.post('/api/website/legal-pages', { fresh: true }))
  assert.deepEqual(fresh.pages.map(p => p.status), ['refreshed', 'refreshed', 'refreshed'])
  const after = await pageBySlug('privacy')
  assert.equal(after.blocks, null, 'the blocks go: a page with blocks never shows its HTML')
  assert.match(after.content, /\{legal_name\}/)
})

test('publishing never compares names, and Copy to staging never writes them', async () => {
  await publish()
  assert.equal((await status()).in_sync, true)
  // A published copy from before the names rule, holding names: the group
  // Site name among them, a column that no longer exists (migration 338).
  // Copy to staging must skip it, not fail on it, brand ticked or not.
  const [{ live }] = await sql`SELECT live_publish_id AS live FROM tenant_site WHERE tenant_id = ${ids.a}`
  await sql`
    UPDATE website_publishes
       SET snapshot = jsonb_set(jsonb_set(jsonb_set(snapshot,
             '{tenant_site,brand_name}', '"Zqn Snapshot Brand"'), '{tenant_site,site_name}', '"Zqn Snapshot Site"'),
             ${['venue_configs', soho, 'site_name']}, '"Zqn Snapshot Soho"')
     WHERE id = ${live}`
  assert.equal((await status()).in_sync, true, 'old names in the published copy are not compared')

  await ok(owner.post('/api/website/tenant-site/publishes/' + live + '/restore', { brand: true }))
  const [ts] = await sql`SELECT brand_name FROM tenant_site WHERE tenant_id = ${ids.a}`
  assert.deepEqual({ ...ts }, { brand_name: 'Zqn Brand Two' }, 'the Brand name stays as it is')
  const [vc] = await sql`SELECT site_name FROM website_config WHERE venue_id = ${soho}`
  assert.equal(vc.site_name, 'Zqn Soho Two')
  assert.equal(title((await page('/')).body), 'Zqn Brand Two')
})

test('the check before publishing warns about a misspelt placeholder on a legal page', async () => {
  const privacy = await pageBySlug('privacy')
  await ok(owner.patch('/api/website/pages/' + privacy.id, { content: '<p>{legal_nme} looks after your data.</p>' }))
  const check = await ok(owner.get('/api/website/tenant-site/publish-check'))
  const warning = check.warnings.find(w => w.code === 'name_placeholder')
  assert.ok(warning, JSON.stringify(check.warnings))
  assert.match(warning.text, /\{legal_nme\}/)
  assert.ok(!check.errors.some(e => e.code === 'name_placeholder'), 'a warning, not an error')
})
