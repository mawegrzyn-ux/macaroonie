// The gift voucher shop on the website (gift vouchers step W2, migration 331;
// docs/VOUCHERS.md 9): the built-in Gift vouchers page is listed and guarded
// like Order online and Loyalty (no delete, unpublish, move or modal; its
// title and blocks change); /vouchers answers 404 while Vouchers are off,
// then shows the page from the published snapshot, DEFAULT_VOUCHERS_PAGE
// for a site published before the page existed, and the stand-alone page
// (voucher_app.eta's shop view) for a site with no published snapshot (D29);
// the shop block is live on any page (it shows the moment Vouchers come on
// and nothing while they are off, with no publish between); the sitemap
// lists /vouchers only while it is open; the page builder's preview
// (GET /api/vouchers/shop) for Website or Gift vouchers View; and the shop's
// facts for the live face never carry the dishes or the VAT.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { pageToken, tokenHash } from '../src/services/voucherSvc.js'

/** The stream a pino logger writes to (Fastify's own copy of pino: its symbol is found by its name). */
function logStream(logger) {
  for (let o = logger; o; o = Object.getPrototypeOf(o)) {
    const key = Object.getOwnPropertySymbols(o).find(s => s.description === 'pino.stream')
    if (key) return logger[key]
  }
  return null
}

let ids, owner, bOwner, settings, page

async function pub(method, url, { headers = {} } = {}) {
  const app = await getApp()
  const res = await app.inject({ method, url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...headers } })
  return { status: res.statusCode, headers: res.headers, body: res.body }
}
const SLUG = 'zqx-site'
const site = { host: SLUG + '.' + env.PUBLIC_ROOT_DOMAIN }
const bSite = { host: 'yyc-site.' + env.PUBLIC_ROOT_DOMAIN }
/** The options each shop block hands to mountVoucherShop() on a page, in order. */
function shopMounts(body) {
  return [...body.matchAll(/mountVoucherShop\(document\.getElementById\('mvch-[^']+'\), (\{.*?\})\)\n/g)].map(m => JSON.parse(m[1]))
}
/** The balance look-up's mounts (step W3): the block's and the stand-alone page's. */
function balanceMounts(body) {
  return [...body.matchAll(/mountVoucherBalance\(document\.getElementById\('mv(?:bal|ch)-[^']+'\), (\{.*?\})\)\n/g)].map(m => JSON.parse(m[1]))
}
const vouchersOn = on => ok(owner.put('/api/vouchers/settings', { enabled: on, settings: settings.settings }))

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures A')
  const fb = await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  assert.deepEqual(fb.failed, [], 'fixtures B')
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  settings = await ok(owner.get('/api/vouchers/settings'))
  assert.equal(settings.enabled, true, 'the fixture switched Vouchers on')
})
after(closeApp)

test('the Gift vouchers page is listed and keeps its address; only its title and blocks change', async () => {
  const pages = await ok(owner.get('/api/website/pages?venue_id=tenant'))
  page = pages.find(p => p.system_key === 'vouchers')
  assert.ok(page, 'made with the site (ensureSystemPages())')
  assert.equal(page.slug, 'vouchers')
  assert.equal(page.title, 'Gift vouchers')
  assert.equal(page.is_published, true)
  assert.equal(page.kind, 'page')
  assert.deepEqual(page.blocks.map(b => b.type), ['voucher_shop', 'voucher_balance'], 'the shop, then the balance look-up (W3)')
  assert.ok(pages.some(p => p.system_key === 'order') && pages.some(p => p.system_key === 'loyalty'), 'the other built-in pages are still there')

  const del = await owner.delete('/api/website/pages/' + page.id)
  assert.equal(del.status, 422)
  assert.match(del.json.error, /gift vouchers page can't be deleted/)
  const unpub = await owner.patch('/api/website/pages/' + page.id, { is_published: false })
  assert.equal(unpub.status, 422)
  assert.match(unpub.json.error, /always published.*Gift vouchers, Settings/)
  const modal = await owner.patch('/api/website/pages/' + page.id, { kind: 'modal' })
  assert.equal(modal.status, 422)
  const moved = await ok(owner.patch('/api/website/pages/' + page.id, { slug: 'elsewhere', title: 'Give a gift' }))
  assert.equal(moved.slug, 'vouchers', 'the slug stays')
  assert.equal(moved.title, 'Give a gift')

  // Another tenant can't see or change it; a role without Website Manage can't either.
  const theirs = await ok(bOwner.get('/api/website/pages?venue_id=tenant'))
  assert.ok(!theirs.some(p => p.id === page.id))
  assert.equal((await bOwner.patch('/api/website/pages/' + page.id, { title: 'Hijacked', blocks: [] })).status, 404)
  assert.equal((await bOwner.delete('/api/website/pages/' + page.id)).status, 404)
  assert.equal((await as(A.viewer, ids.a).patch('/api/website/pages/' + page.id, { title: 'x' })).status, 403)
  // /p/<its slug> isn't its address.
  const ts = await ok(owner.get('/api/website/tenant-site'))
  assert.equal(ts.is_published, false, 'the fixture\'s site is not published')
})

test('with no published site, /vouchers is the stand-alone shop (D29); not found while Vouchers are off', async () => {
  const res = await pub('GET', '/vouchers', { headers: site })
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.match(res.body, /data-voucher-shop-page/, 'voucher_app.eta\'s shop view')
  assert.match(res.body, /import \{ mountVoucherShop, mountVoucherBalance \} from '\/voucher-api\/app\.js'/)
  const [opts] = shopMounts(res.body)
  assert.deepEqual(opts, { slug: SLUG, api: '/voucher-api', titleTag: 'h1', title: '', intro: '', showFace: true })
  // W3: the balance look-up under the shop, with the account's state read live (the loyalty fixture's programme is on).
  assert.deepEqual(balanceMounts(res.body), [{
    slug: SLUG, api: '/voucher-api', loyaltyApi: '/loyalty-api', titleTag: 'h2', title: '', intro: '',
    accounts: { open: true, loyalty: true }, showAccount: true,
  }])
  const title = /<title>([^<]*)<\/title>/.exec(res.body)?.[1] || ''
  assert.ok(title.startsWith(settings.settings.site.title + ' - ') && title.length > settings.settings.site.title.length + 3, 'the settings\' title and the brand: ' + title)
  assert.doesNotMatch(res.body, /noindex/, 'a shop, not a voucher: indexable')
  assert.match(String(res.headers['cache-control']), /max-age=0/)
  // Another tenant's site shows its own shop.
  const theirs = await pub('GET', '/vouchers', { headers: bSite })
  assert.equal(shopMounts(theirs.body)[0].slug, 'yyc-site')

  await vouchersOn(false)
  const off = await pub('GET', '/vouchers', { headers: site })
  assert.equal(off.status, 404)
  assert.match(off.body, /Gift vouchers aren(&#39;|')t sold here/)
  assert.equal((await pub('GET', '/vouchers', { headers: { host: 'no-such-site.' + env.PUBLIC_ROOT_DOMAIN } })).status, 404)
  await vouchersOn(true)
  assert.equal((await pub('GET', '/vouchers', { headers: site })).status, 200)
})

test('a deactivated tenant\'s /vouchers and voucher pages are not found, like the rest of its site (W2 review fixes)', async () => {
  const [v] = await sql`
    SELECT id, tenant_id, code_hash, page_token_hash FROM vouchers
     WHERE tenant_id = ${ids.a} AND status = 'active' AND page_token_hash IS NOT NULL ORDER BY created_at, id LIMIT 1`
  assert.ok(v, 'a voucher with a page')
  const token = pageToken(v)
  assert.equal(tokenHash(token), v.page_token_hash)
  assert.equal((await pub('GET', '/vouchers', { headers: site })).status, 200)
  assert.equal((await pub('GET', '/v/' + token, { headers: site })).status, 200, 'its voucher page while active')
  await sql`UPDATE tenants SET is_active = false WHERE id = ${ids.a}`
  try {
    assert.equal((await pub('GET', '/voucher-api/t/' + SLUG)).status, 404, 'the shop\'s API turns it away')
    const shopPage = await pub('GET', '/vouchers', { headers: site })
    assert.equal(shopPage.status, 404, 'never a branded shop whose API answers 404')
    assert.doesNotMatch(shopPage.body, /mountVoucherShop/)
    assert.equal((await pub('GET', '/v/' + token, { headers: site })).status, 404, 'nor its voucher page')
  } finally {
    await sql`UPDATE tenants SET is_active = true WHERE id = ${ids.a}`
  }
  assert.equal((await pub('GET', '/vouchers', { headers: site })).status, 200, 'back once it is active again')
})

test('the stand-alone /vouchers and a voucher\'s page are sent once: nothing is rendered or sent after the page (web merge fixes)', async () => {
  // The API's log at warn, captured: a second send logs "Reply was already sent" (FST_ERR_REP_ALREADY_SENT).
  const app = await getApp()
  const stream = logStream(app.log)
  assert.ok(stream?.write, 'the API\'s log stream')
  const level = app.log.level
  const lines = []
  const write = stream.write
  stream.write = function (chunk, ...rest) { lines.push(String(chunk)); return write.call(this, chunk, ...rest) }
  app.log.level = 'warn'
  try {
    const [v] = await sql`
      SELECT id, tenant_id, code_hash FROM vouchers
       WHERE tenant_id = ${ids.a} AND status = 'active' AND page_token_hash IS NOT NULL ORDER BY created_at, id LIMIT 1`
    for (let i = 0; i < 3; i++) {
      assert.equal((await pub('GET', '/vouchers', { headers: site })).status, 200)
      assert.equal((await pub('GET', '/vouchers', { headers: bSite })).status, 200)
      assert.equal((await pub('GET', '/v/' + pageToken(v), { headers: site })).status, 200)
    }
    // Not found still renders its page once; so do the site's loyalty web app files (the same pattern).
    assert.equal((await pub('GET', '/v/' + 'x'.repeat(32), { headers: site })).status, 404)
    for (const file of ['/loyalty/manifest.webmanifest', '/loyalty/sw.js']) {
      assert.ok([200, 404].includes((await pub('GET', file, { headers: site })).status), file)
    }
    await new Promise(r => setTimeout(r, 200))
  } finally {
    stream.write = write
    app.log.level = level
  }
  const sentTwice = lines.filter(l => /already sent|FST_ERR_REP_ALREADY_SENT/.test(l))
  assert.equal(sentTwice.length, 0, 'sent once: ' + (sentTwice[0] || '').slice(0, 300))
})

test('published: /vouchers is the Gift vouchers page from the snapshot, with the blocks round the shop', async () => {
  const blocks = [
    { id: 'hello', type: 'heading', data: { heading: 'Treat someone' } },
    { id: 'shop1', type: 'voucher_shop', data: { heading: 'Our vouchers', intro: 'Sent by email.', show_face: false, container: 'wide', accent: '#ffeeaa' } },
    { id: 'bal1', type: 'voucher_balance', data: { heading: 'How much is left?', show_account: false, container: 'boxed', accent: '#ffeeaa' } },
  ]
  await ok(owner.patch('/api/website/pages/' + page.id, { blocks }))
  await ok(owner.patch('/api/website/tenant-site', { is_published: true }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))

  const res = await pub('GET', '/vouchers', { headers: site })
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.match(res.body, /<title>Give a gift/)
  assert.match(res.body, /Treat someone/)
  assert.doesNotMatch(res.body, /data-voucher-shop-page/, 'the site\'s own page, not the stand-alone one')
  const mounts = shopMounts(res.body)
  assert.equal(mounts.length, 1, 'one shop')
  assert.deepEqual(mounts[0], { slug: SLUG, api: '/voucher-api', titleTag: 'h2', title: 'Our vouchers', intro: 'Sent by email.', showFace: false })
  assert.match(res.body, /max-width:1100px/, 'the block is wide')
  assert.match(res.body, /--mvch-primary:#ffeeaa;--mvch-on-primary:#111111/, 'dark words on a light button')
  // W3: the balance block draws its look-up with its own options.
  assert.match(res.body, /data-voucher-balance/)
  assert.deepEqual(balanceMounts(res.body), [{
    slug: SLUG, api: '/voucher-api', loyaltyApi: '/loyalty-api', titleTag: 'h2', title: 'How much is left?', intro: '',
    accounts: { open: true, loyalty: true }, showAccount: false,
  }])
  assert.match(res.body, /max-width:880px/, 'the balance block is boxed')

  const p = await pub('GET', '/p/vouchers', { headers: site })
  assert.equal(p.status, 302)
  assert.equal(p.headers.location, '/vouchers')
  const sitemap = await pub('GET', '/sitemap.xml', { headers: site })
  assert.match(sitemap.body, /\/vouchers</, 'listed while it is open')
  assert.doesNotMatch(sitemap.body, /\/loyalty</, 'the members\' page still left out')
  const llms = await pub('GET', '/llms.txt', { headers: site })
  assert.match(llms.body, /\[Give a gift\]\(http[^)]*\/vouchers\)/)
})

test('a site published before the page existed shows DEFAULT_VOUCHERS_PAGE until it is published again', async () => {
  // The live copy (its History row, migration 340) as a site published before migration 331 has it: no Gift vouchers page.
  await sql`
    UPDATE website_publishes wp SET snapshot = jsonb_set(wp.snapshot, '{tenant_pages}',
      COALESCE((SELECT jsonb_agg(p) FROM jsonb_array_elements(wp.snapshot->'tenant_pages') p WHERE p->>'system_key' IS DISTINCT FROM 'vouchers'), '[]'::jsonb))
      FROM tenant_site ts
     WHERE ts.tenant_id = ${ids.a} AND wp.id = ts.live_publish_id AND wp.tenant_id = ts.tenant_id`
  const res = await pub('GET', '/vouchers', { headers: site })
  assert.equal(res.status, 200, res.body.slice(0, 300))
  assert.match(res.body, /<title>Gift vouchers/, 'the default page\'s title')
  assert.doesNotMatch(res.body, /Treat someone/, 'not the page it hasn\'t published')
  assert.doesNotMatch(res.body, /data-voucher-shop-page/, 'the site\'s template, not the stand-alone page')
  assert.deepEqual(shopMounts(res.body), [{ slug: SLUG, api: '/voucher-api', titleTag: 'h2', title: '', intro: '', showFace: true }], 'the shop with the settings\' words')
  const sitemap = await pub('GET', '/sitemap.xml', { headers: site })
  assert.doesNotMatch(sitemap.body, /\/vouchers</, 'not in the snapshot, so not listed')
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const again = await pub('GET', '/vouchers', { headers: site })
  assert.match(again.body, /Treat someone/, 'its own page once published again')
})

test('the shop block on any page is live: it shows the moment Vouchers come on, and nothing while they are off', async () => {
  const ts = await ok(owner.get('/api/website/tenant-site'))
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [{ id: 'home-shop', type: 'voucher_shop', data: {} }, ...(ts.home_blocks || [])] }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const home = await pub('GET', '/', { headers: site })
  assert.match(home.body, /data-voucher-shop/)
  assert.deepEqual(shopMounts(home.body), [{ slug: SLUG, api: '/voucher-api', titleTag: 'h2', title: '', intro: '', showFace: true }])
  assert.match(home.body, /max-width:880px/, 'boxed by default')

  // Off: no publish needed for it to go (live data, never the snapshot).
  await vouchersOn(false)
  const off = await pub('GET', '/', { headers: site })
  assert.equal(off.status, 200)
  assert.doesNotMatch(off.body, /data-voucher-shop|mountVoucherShop|mountVoucherBalance/, 'the block shows nothing')
  assert.equal((await pub('GET', '/vouchers', { headers: site })).status, 404)
  assert.doesNotMatch((await pub('GET', '/sitemap.xml', { headers: site })).body, /\/vouchers</, 'not listed while it isn\'t found')
  assert.doesNotMatch((await pub('GET', '/llms.txt', { headers: site })).body, /\/vouchers\)/)
  await vouchersOn(true)
  assert.match((await pub('GET', '/', { headers: site })).body, /data-voucher-shop/)
})

test('the page builder\'s preview: GET /api/vouchers/shop for Website or Gift vouchers View, { on: false } while off', async () => {
  const shop = await ok(owner.get('/api/vouchers/shop'))
  assert.equal(shop.on, true)
  assert.equal(shop.site.slug, SLUG)
  assert.equal(shop.site.title, settings.settings.site.title)
  const kinds = shop.designs.map(d => d.kind).sort()
  assert.deepEqual(kinds, ['item', 'money'], 'the fixture\'s designs on sale on the website')
  for (const d of shop.designs) assert.ok(d.layout?.front, d.name + ': its card')
  assert.ok(shop.brand.venues.length >= 1 && shop.brand.venues.every(v => v.id && v.name), 'the venues, for the card\'s "valid at"')
  assert.equal(typeof shop.payment.ready, 'boolean')
  assert.ok(!('publishable_key' in shop.payment) && !('account' in shop.payment), 'never Stripe\'s keys or account')
  // The two ticks as the shop shows them, for the canvas to draw (business
  // names): the shop's own words, the names filled in.
  const live = JSON.parse((await pub('GET', '/voucher-api/t/' + SLUG)).body)
  assert.deepEqual(shop.words, live.words)
  assert.ok(!/\{(brand|legal_name)\}/.test(shop.words.terms_text + shop.words.marketing_text), 'no placeholder left')
  // Gift vouchers Use without Website (an operator): allowed; neither (a viewer): refused.
  assert.equal((await as(A.operator, ids.a).get('/api/vouchers/shop')).status, 200)
  assert.equal((await as(A.viewer, ids.a).get('/api/vouchers/shop')).status, 403)
  // Another tenant sees its own designs only.
  const theirs = await ok(bOwner.get('/api/vouchers/shop'))
  assert.ok(theirs.designs.every(d => !shop.designs.some(x => x.id === d.id)))
  await vouchersOn(false)
  assert.deepEqual(await ok(owner.get('/api/vouchers/shop')), { on: false })
  await vouchersOn(true)
})

test('the shop\'s facts for the live face: each design\'s product as the shared rules read it, never its dishes or VAT', async () => {
  const res = await pub('GET', '/voucher-api/t/' + SLUG)
  assert.equal(res.status, 200, res.body)
  const shop = JSON.parse(res.body)
  const item = shop.designs.find(d => d.kind === 'item')
  const money = shop.designs.find(d => d.kind === 'money')
  assert.equal(money.status, 'on_sale')
  assert.deepEqual(money.product.amounts, money.amounts)
  assert.deepEqual(money.product.sell, { web: true })
  assert.deepEqual(Object.keys(item.product.item).sort(), ['label', 'qty'], 'what it buys, never its dishes or VAT rate')
  assert.ok(!/item_ids|section_ids|vat_rate|order_type_ids/.test(res.body))
  assert.ok(Array.isArray(shop.brand.venues) && shop.brand.terms)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM website_pages WHERE system_key = 'vouchers'`
  assert.equal(n, 2, 'one Gift vouchers page per tenant with a site')
})
