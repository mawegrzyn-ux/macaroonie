// The booking pages and the public booking API on the names rule
// (docs/BUSINESS_NAMES.md, pull request 3): the widget look-up
// (GET /widget-api/venues/lookup), a venue's widget details
// (GET /widget-api/venues/:id) and the guest's manage page (/manage/:token)
// name the group by its Brand name (the Account name when it has none), or,
// for one venue, that location's own Site name while it uses its own look.
// Read live: nothing here waits for Publish. The group's old Site name column
// (removed in pull request 12) is never read.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'

let ids, owner, guest, ware, soho, token

async function venue(name) {
  const row = await ok(owner.post('/api/venues', { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), timezone: 'Europe/London' }))
  await ok(owner.post('/api/website/config', { venue_id: row.id }))
  return row.id
}

const lookup = async () => (await ok(guest.get('/widget-api/venues/lookup?slug=zqn-site'))).site_name
const widgetName = async id => (await ok(guest.get('/widget-api/venues/' + id))).site_name
async function managePage() {
  const r = await guest.get('/manage/' + token)
  assert.equal(r.status, 200, r.body.slice(0, 200))
  return {
    h1: r.body.match(/<h1>([^<]*)<\/h1>/)?.[1],
    title: r.body.match(/<title>([^<]*)<\/title>/)?.[1],
    body: r.body,
  }
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  guest = as(null, null)
  await ok(owner.patch('/api/website/tenant-site', { subdomain_slug: 'zqn-site' }))
  ware = await venue('Zqn Ware')
  soho = await venue('Zqn Soho')
  const table = await ok(owner.post(`/api/venues/${ware}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }))
  ;[{ manage_token: token }] = await sql`
    INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, guest_email)
    VALUES (${ids.a}, ${ware}, ${table.id}, '2027-03-05T19:00:00Z', '2027-03-05T20:30:00Z', 2, 'Zqn Guest', 'guest@zqn.test')
    RETURNING manage_token`
  // The group Site name as it was before migration 337: no booking page reads it now.
  await sql`UPDATE tenant_site SET site_name = 'Zqn Old Site' WHERE tenant_id = ${ids.a}`
})
after(closeApp)

test('no Brand name: the Account name, never the old Site name or the address slug', async () => {
  for (const brand of [null, '   ']) {
    await ok(owner.patch('/api/website/tenant-site', { brand_name: brand }))
    assert.equal(await lookup(), 'Thai House', 'the look-up, Brand name ' + JSON.stringify(brand))
    assert.equal(await widgetName(ware), 'Thai House', 'a venue\'s widget details')
    const page = await managePage()
    assert.equal(page.h1, 'Thai House', 'the manage page\'s heading')
    assert.equal(page.title, 'Your booking at Zqn Ware &ndash; Thai House', 'its tab: the venue, then the name')
    assert.doesNotMatch(page.body, /Zqn Old Site/)
  }
})

test('a Brand name: every booking page names it, escaped on the manage page', async () => {
  await ok(owner.patch('/api/website/tenant-site', { brand_name: ' Zqn Smith & <Sons> ' }))
  assert.equal(await lookup(), 'Zqn Smith & <Sons>', 'trimmed, as typed in the JSON')
  assert.equal(await widgetName(ware), 'Zqn Smith & <Sons>')
  const page = await managePage()
  assert.equal(page.h1, 'Zqn Smith &amp; &lt;Sons&gt;', 'escaped for HTML')
  assert.equal(page.title, 'Your booking at Zqn Ware &ndash; Zqn Smith &amp; &lt;Sons&gt;')
  assert.doesNotMatch(page.body, /<Sons>/)
  assert.match(page.body, /<p class="venue">Zqn Ware<\/p>/, 'the venue under the heading')
})

test('a location\'s own Site name: only while it uses its own look, at once, for that venue only', async () => {
  await ok(owner.patch('/api/website/tenant-site', { brand_name: 'Zqn One Thai' }))
  await ok(owner.patch('/api/website/config?venue_id=' + ware, { site_name: 'Zqn One Thai Ware' }))
  assert.equal(await widgetName(ware), 'Zqn One Thai', 'its own look is off: the Brand name')
  assert.equal((await managePage()).h1, 'Zqn One Thai')

  await ok(owner.patch('/api/website/config?venue_id=' + ware, { use_brand_override: true }))
  assert.equal(await widgetName(ware), 'Zqn One Thai Ware', 'its own look on: its own name, no Publish needed')
  const page = await managePage()
  assert.equal(page.h1, 'Zqn One Thai Ware')
  assert.equal(page.title, 'Your booking at Zqn Ware &ndash; Zqn One Thai Ware')
  assert.equal(await widgetName(soho), 'Zqn One Thai', 'another venue keeps the Brand name')
  assert.equal(await lookup(), 'Zqn One Thai', 'the look-up names the whole site: the Brand name')

  // Named as its venue: the tab says the name once.
  await ok(owner.patch('/api/website/config?venue_id=' + ware, { site_name: 'Zqn Ware' }))
  assert.equal((await managePage()).title, 'Your booking at Zqn Ware')

  await ok(owner.patch('/api/website/config?venue_id=' + ware, { use_brand_override: false }))
  assert.equal(await widgetName(ware), 'Zqn One Thai', 'its own look off again: back to the Brand name')
  assert.equal((await managePage()).h1, 'Zqn One Thai')
})
