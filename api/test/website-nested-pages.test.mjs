// Pages inside pages (the owner's ask, 22 Dec 2026; migration 378,
// shared/pageTree.js): a page can sit inside another page of its scope (the
// group's pages, or one location's), up to 3 levels, and its address says so
// (/p/menus/lunch).
//   The page routes: a page made inside another comes back with its path; a
//   change the tree's rules refuse is 422 in their words (a modal inside a
//   page, a built-in page with a parent, a 4th level, a loop, another
//   tenant's page, a location's page under a group page, a page with pages
//   inside becoming a modal); a renamed parent takes the pages inside along;
//   a page moves with the pages inside it; a page with pages inside isn't
//   deleted; a slug taken is refused in words; a new or moved page goes last
//   among its siblings; PATCH /pages/reorder orders one list of siblings,
//   refuses a list that isn't the one the scope has (409 with it as it is)
//   and writes only the places that change.
//   The site (staging): a page at its path, a location's too; a moved
//   page's old address 302s to its new one with the query kept; one
//   trailing slash; an encoded slash, more parts than pages go deep and
//   /p/ alone are not found; a built-in page's slug 302s to its own
//   address; the footer's legal links, the cookie banner's link and the
//   sitemap give the address at its path.
//   The table's trigger stops a 4th level written by hand (its 3 is
//   MAX_PAGE_DEPTH).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { MAX_PAGE_DEPTH, siblingGroup } from '../../shared/pageTree.js'

const ROOT = env.PUBLIC_ROOT_DOMAIN
const LIVE = 'zqx-site.' + ROOT
const STAGING = 'staging-zqx-site.' + ROOT
const PAGES = '/api/website/pages'

let ids, owner, viewer, W, venueSlug, theirPage

async function page(url, { host = STAGING } = {}) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, host } })
  return { status: res.statusCode, body: res.body, headers: res.headers }
}
const words = (id, text) => [{ id, type: 'text', data: { html: '<p>' + text + '</p>' } }]
const make = (body, where = 'tenant') => owner.post(PAGES + '?venue_id=' + where, { kind: 'page', blocks: [], ...body })
const made = async (body, where) => {
  const res = await make(body, where)
  assert.equal(res.status, 201, res.body)
  return res.json
}
const list = (where = 'tenant') => ok(owner.get(PAGES + '?venue_id=' + where))
const byId = async (id, where) => (await list(where)).find(p => p.id === id)
const refused = (res, status, words, what = '') => {
  assert.equal(res.status, status, what + ' ' + res.body)
  assert.match(res.json.error, words, what)
}
const countPages = async () => (await sql`SELECT count(*)::int AS n FROM website_pages WHERE tenant_id = ${ids.a}`)[0].n

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  W = filled.ids.venue
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  ;[{ slug: venueSlug }] = await sql`SELECT slug FROM venues WHERE id = ${W}`
  // Staging without a password, so the tests can open it; the site live.
  await ok(owner.put('/api/website/tenant-site/staging-access', { password: null }))
  await ok(owner.patch('/api/website/tenant-site', { is_published: true }))
  theirPage = await ok(as(B.owner, ids.b).post(PAGES + '?venue_id=tenant', { slug: 'wvb-theirs', title: 'Theirs', kind: 'page', blocks: [] }))
})
after(closeApp)

let menus, lunch, kids, dinner, deal

test('a page made inside another: its path, and last among its siblings', async () => {
  menus = await made({ slug: 'zn-menus', title: 'Menus', blocks: words('m1', 'Zn menus words') })
  assert.equal(menus.parent_id, null)
  assert.equal(menus.path, 'zn-menus')
  lunch = await made({ slug: 'zn-lunch', title: 'Lunch', parent_id: menus.id, blocks: words('l1', 'Zn lunch words') })
  assert.equal(lunch.parent_id, menus.id)
  assert.equal(lunch.path, 'zn-menus/zn-lunch')
  dinner = await made({ slug: 'zn-dinner', title: 'Dinner', parent_id: menus.id, sort_order: 0 })
  assert.equal(dinner.path, 'zn-menus/zn-dinner')
  assert.ok(dinner.sort_order > lunch.sort_order, 'a new page goes last among its siblings (a sort_order sent is not taken)')
  kids = await made({ slug: 'zn-kids', title: 'Kids', parent_id: lunch.id, blocks: words('k1', 'Zn kids words') })
  assert.equal(kids.path, 'zn-menus/zn-lunch/zn-kids', 'three levels')
  const top = siblingGroup(await list(), { kind: 'page', parent_id: null })
  assert.equal(top.at(-1).id, menus.id, 'last at the top level')
  deal = await made({ slug: 'zn-deal', title: 'Deal', kind: 'modal' })
  assert.equal(deal.path, 'zn-deal')
  // A location's pages are their own scope.
  const venueTop = await made({ slug: 'zn-events', title: 'Events' }, W)
  const venueIn = await made({ slug: 'zn-quiz', title: 'Quiz', parent_id: venueTop.id, blocks: words('q1', 'Zn quiz words') }, W)
  assert.equal(venueIn.path, 'zn-events/zn-quiz')
})

test('where a page can\'t go: 422 in the tree\'s words, nothing written', async () => {
  const before = await countPages()
  const pages = await list()
  const order = pages.find(p => p.system_key === 'order')
  refused(await make({ slug: 'zn-pop', title: 'Pop', kind: 'modal', parent_id: menus.id }), 422, /A pop-up can't sit inside a page/)
  refused(await owner.patch(PAGES + '/' + order.id, { parent_id: menus.id }), 422, /Order online stays at its own address/)
  refused(await owner.patch(PAGES + '/' + order.id, { parent_id: theirPage.id }), 422, /Order online stays at its own address/)
  refused(await make({ slug: 'zn-deep', title: 'Deep', parent_id: kids.id }), 422, /4 levels deep: pages go 3 levels deep at most/)
  refused(await owner.patch(PAGES + '/' + menus.id, { parent_id: kids.id }), 422, /itself or a page inside it/)
  refused(await owner.patch(PAGES + '/' + menus.id, { parent_id: menus.id }), 422, /itself or a page inside it/)
  refused(await make({ slug: 'zn-their', title: 'In theirs', parent_id: theirPage.id }), 422, /isn't one of this site's pages/)
  refused(await make({ slug: 'zn-mixed', title: 'Mixed', parent_id: menus.id }, W), 422, /isn't one of this site's pages/)
  refused(await make({ slug: 'zn-in-deal', title: 'In a modal', parent_id: deal.id }), 422, /A page can't sit inside a pop-up/)
  refused(await make({ slug: 'zn-in-order', title: 'In ordering', parent_id: order.id }), 422, /A page can't sit inside Order online/)
  refused(await owner.patch(PAGES + '/' + menus.id, { kind: 'modal', parent_id: null }), 422, /pages inside it, so it can't be a pop-up/)
  refused(await owner.patch(PAGES + '/' + lunch.id, { kind: 'modal' }), 422, /pages inside it, so it can't be a pop-up/)
  refused(await owner.patch(PAGES + '/' + dinner.id, { kind: 'modal' }), 422, /A pop-up can't sit inside a page/)
  assert.equal(await countPages(), before, 'no page made')
  assert.equal((await byId(menus.id)).kind, 'page')
  assert.equal((await byId(menus.id)).parent_id, null)
  // A built-in page sent to the top level stays as it is.
  const same = await ok(owner.patch(PAGES + '/' + order.id, { parent_id: null }))
  assert.equal(same.parent_id, null)
  assert.equal(same.path, 'order')
  assert.equal((await owner.patch(PAGES + '/' + menus.id, { parent_id: 'not-an-id' })).status, 400)
})

test('a renamed parent takes the pages inside along', async () => {
  const renamed = await ok(owner.patch(PAGES + '/' + menus.id, { slug: 'zn-food' }))
  assert.equal(renamed.path, 'zn-food')
  assert.equal((await byId(lunch.id)).path, 'zn-food/zn-lunch')
  assert.equal((await byId(kids.id)).path, 'zn-food/zn-lunch/zn-kids')
  await ok(owner.patch(PAGES + '/' + menus.id, { slug: 'zn-menus' }))
  assert.equal((await byId(kids.id)).path, 'zn-menus/zn-lunch/zn-kids')
})

test('a page moves with the pages inside it, last among its new siblings', async () => {
  const about = await made({ slug: 'zn-about', title: 'About' })
  const story = await made({ slug: 'zn-story', title: 'Story', parent_id: about.id })
  const moved = await ok(owner.patch(PAGES + '/' + lunch.id, { parent_id: about.id }))
  assert.equal(moved.path, 'zn-about/zn-lunch')
  assert.ok(moved.sort_order > story.sort_order, 'last inside about')
  assert.equal((await byId(kids.id)).path, 'zn-about/zn-lunch/zn-kids')
  // Lunch brings a level with it: not inside story (that would be 4 deep).
  refused(await owner.patch(PAGES + '/' + lunch.id, { parent_id: story.id }), 422, /4 levels deep/)
  const top = await ok(owner.patch(PAGES + '/' + lunch.id, { parent_id: null }))
  assert.equal(top.path, 'zn-lunch')
  assert.equal((await byId(kids.id)).path, 'zn-lunch/zn-kids')
  const back = await ok(owner.patch(PAGES + '/' + lunch.id, { parent_id: menus.id }))
  assert.equal(back.path, 'zn-menus/zn-lunch')
  assert.equal((await byId(kids.id)).path, 'zn-menus/zn-lunch/zn-kids')
  // A page that becomes a modal goes last among the modals.
  const pop = await ok(owner.patch(PAGES + '/' + story.id, { kind: 'modal', parent_id: null }))
  assert.equal(pop.kind, 'modal')
  assert.equal(pop.path, 'zn-story')
  assert.equal(siblingGroup(await list(), { kind: 'modal' }).at(-1).id, story.id)
  await ok(owner.delete(PAGES + '/' + story.id))
  await ok(owner.delete(PAGES + '/' + about.id))
})

test('a page with pages inside it isn\'t deleted until they are moved out or deleted', async () => {
  const box = await made({ slug: 'zn-box', title: 'Box' })
  const inner = await made({ slug: 'zn-inner', title: 'Inner', parent_id: box.id })
  refused(await owner.delete(PAGES + '/' + box.id), 409, /^It has pages inside it: move them out or delete them first$/)
  assert.ok(await byId(box.id), 'still there')
  await ok(owner.delete(PAGES + '/' + inner.id))
  await ok(owner.delete(PAGES + '/' + box.id))
  assert.equal(await byId(box.id), undefined)
})

test('a slug is used once per scope: refused in words, wherever the other page sits', async () => {
  refused(await make({ slug: 'zn-lunch', title: 'Another lunch' }), 409,
    /^zn-lunch is already the address of Lunch \(\/p\/zn-menus\/zn-lunch\): each page needs its own, even inside different pages$/)
  refused(await owner.patch(PAGES + '/' + dinner.id, { slug: 'zn-kids' }), 409, /zn-kids is already the address of Kids \(\/p\/zn-menus\/zn-lunch\/zn-kids\)/)
  refused(await make({ slug: 'zn-deal', title: 'Deal page' }), 409, /zn-deal is already the address of Deal \(#modal\/zn-deal\)/)
  refused(await make({ slug: 'order', title: 'Order' }), 409, /order is already the address of .* \(\/order\)/)
  refused(await make({ slug: 'zn-quiz', title: 'Quiz' }, W), 409, new RegExp('zn-quiz is already the address of Quiz \\(/locations/' + venueSlug + '/p/zn-events/zn-quiz\\)'))
  // The same slug in another scope is fine; the same slug unchanged too.
  const other = await made({ slug: 'zn-lunch', title: 'Lunch here' }, W)
  await ok(owner.delete(PAGES + '/' + other.id))
  await ok(owner.patch(PAGES + '/' + dinner.id, { slug: 'zn-dinner', title: 'Dinner' }))
})

test('reorder: one list of siblings, the whole list, only the places that change written', async () => {
  const path = PAGES + '/reorder?venue_id=tenant'
  const top = siblingGroup(await list(), { kind: 'page', parent_id: null })
  assert.ok(top.length >= 4)
  const reversed = top.map(p => p.id).reverse()
  const res = await ok(owner.patch(path, { kind: 'page', parent_id: null, ids: reversed }))
  assert.equal(res.ok, true)
  assert.deepEqual(siblingGroup(await list(), { kind: 'page', parent_id: null }).map(p => p.id), reversed)
  const places = await sql`SELECT sort_order FROM website_pages WHERE id = ANY(${reversed}::uuid[]) ORDER BY sort_order`
  assert.deepEqual(places.map(r => r.sort_order), reversed.map((_, i) => i))

  // Swapping two writes those two rows only (a row's xmin changes when it is written).
  const xmins = async () => new Map((await sql`SELECT id, xmin::text AS x FROM website_pages WHERE tenant_id = ${ids.a}`).map(r => [r.id, r.x]))
  const was = await xmins()
  const swapped = [...reversed]
  ;[swapped[0], swapped[1]] = [swapped[1], swapped[0]]
  assert.equal((await ok(owner.patch(path, { kind: 'page', parent_id: null, ids: swapped }))).changed, 2)
  const now = await xmins()
  assert.deepEqual([...now].filter(([id, x]) => was.get(id) !== x).map(([id]) => id).sort(), [swapped[0], swapped[1]].sort())
  assert.equal((await ok(owner.patch(path, { kind: 'page', parent_id: null, ids: swapped }))).changed, 0, 'the same order writes nothing')

  // The list changed: one missing, one twice, one of another list.
  const changed = await owner.patch(path, { kind: 'page', parent_id: null, ids: swapped.slice(1) })
  refused(changed, 409, /^The list changed: here it is as it is now$/)
  assert.equal(changed.json.code, 'list_changed')
  assert.deepEqual(changed.json.ids, swapped, 'the list as it is now')
  refused(await owner.patch(path, { kind: 'page', parent_id: null, ids: [...swapped.slice(1), swapped[1]] }), 409, /list changed/)
  refused(await owner.patch(path, { kind: 'page', parent_id: null, ids: [...swapped, lunch.id] }), 409, /list changed/)
  refused(await owner.patch(path, { kind: 'page', parent_id: null, ids: [...swapped.slice(1), deal.id] }), 409, /list changed/, 'a modal in a page list')
  refused(await owner.patch(PAGES + '/reorder?venue_id=' + W, { kind: 'page', parent_id: null, ids: swapped }), 409, /list changed/, 'another scope\'s ids')
  refused(await owner.patch(path, { kind: 'page', parent_id: null, ids: [...swapped.slice(1), theirPage.id] }), 409, /list changed/, 'another tenant\'s page')
  assert.equal((await owner.patch(path, { kind: 'page', parent_id: null, ids: [] })).status, 400)
  assert.equal((await viewer.patch(path, { kind: 'page', parent_id: null, ids: swapped })).status, 403)

  // The pages inside a page, and the modals.
  const inside = siblingGroup(await list(), { kind: 'page', parent_id: menus.id }).map(p => p.id)
  assert.deepEqual(inside, [dinner.id, lunch.id], 'lunch came back last')
  await ok(owner.patch(path, { kind: 'page', parent_id: menus.id, ids: [lunch.id, dinner.id] }))
  assert.deepEqual(siblingGroup(await list(), { kind: 'page', parent_id: menus.id }).map(p => p.id), [lunch.id, dinner.id])
  const pop = await made({ slug: 'zn-pop', title: 'A pop', kind: 'modal' })
  await ok(owner.patch(path, { kind: 'modal', ids: [pop.id, deal.id] }))
  assert.deepEqual(siblingGroup(await list(), { kind: 'modal' }).map(p => p.id), [pop.id, deal.id])
})

test('the site: a page at its path, an old address forwarded, nothing else', async () => {
  const drawn = await page('/p/zn-menus/zn-lunch')
  assert.equal(drawn.status, 200)
  assert.match(drawn.body, /Zn lunch words/)
  assert.match(drawn.body, /rel="canonical" href="[^"]+\/p\/zn-menus\/zn-lunch"/)
  assert.match((await page('/p/zn-menus/zn-lunch/zn-kids')).body, /Zn kids words/, 'three levels')
  assert.match((await page('/p/zn-menus')).body, /Zn menus words/)
  const slash = await page('/p/zn-menus/zn-lunch/')
  assert.equal(slash.status, 200, 'one trailing slash')
  assert.match(slash.body, /Zn lunch words/)

  // A moved page's old address: 302 to where it lives, the query kept.
  const old = await page('/p/zn-lunch?x=1&y=2')
  assert.equal(old.status, 302)
  assert.equal(old.headers.location, '/p/zn-menus/zn-lunch?x=1&y=2')
  assert.equal((await page('/p/zn-other/zn-kids')).headers.location, '/p/zn-menus/zn-lunch/zn-kids')

  // Not a page's address.
  for (const url of ['/p/zn-menus%2Fzn-lunch', '/p/zn-menus/zn-lunch%2F', '/p/zn-m%65nus', '/p/a/b/c/d', '/p/zn-menus/zn-lunch/zn-kids/zn-more',
    '/p/', '/p/zn-nothing', '/p/zn-menus//zn-lunch', '/p/Zn-Menus']) {
    assert.equal((await page(url)).status, 404, url)
  }
  // A built-in page's slug goes to its own address, as before.
  const order = await page('/p/order')
  assert.equal(order.status, 302)
  assert.equal(order.headers.location, '/order')

  // A location's page at its path, and its old address forwarded.
  const quiz = await page('/locations/' + venueSlug + '/p/zn-events/zn-quiz')
  assert.equal(quiz.status, 200)
  assert.match(quiz.body, /Zn quiz words/)
  const oldQuiz = await page('/locations/' + venueSlug + '/p/zn-quiz?z=3')
  assert.equal(oldQuiz.status, 302)
  assert.equal(oldQuiz.headers.location, '/locations/' + venueSlug + '/p/zn-events/zn-quiz?z=3')
  assert.equal((await page('/locations/' + venueSlug + '/p/zn-events%2Fzn-quiz')).status, 404)
  assert.equal((await page('/locations/' + venueSlug + '/p/zn-menus/zn-lunch')).status, 404, 'a group page is not a location\'s')
  assert.equal((await page('/locations/zn-nowhere/p/zn-events')).status, 404)
})

test('the footer\'s legal links and the cookie banner\'s link go to a page at its path', async () => {
  const terms = await made({ slug: 'zn-terms', title: 'Zn Terms', parent_id: menus.id })
  await ok(owner.patch(PAGES + '/' + terms.id, { is_legal: true }))
  await made({ slug: 'cookies', title: 'Zn Cookies', parent_id: menus.id })
  await ok(owner.patch('/api/website/tenant-site', { cookies_banner_enabled: true }))
  await ok(owner.patch(PAGES + '/' + menus.id, { blocks: [...words('m1', 'Zn menus words'), { id: 'zn-foot', type: 'footer', data: { show_legal_links: true } }] }))
  const drawn = await page('/p/zn-menus')
  assert.equal(drawn.status, 200)
  assert.match(drawn.body, /<a href="\/p\/zn-menus\/zn-terms">Zn Terms<\/a>/, 'the footer\'s legal link')
  assert.match(drawn.body, /<a href="\/p\/zn-menus\/cookies">Zn Cookies<\/a>/, 'the footer\'s legal link')
  assert.match(drawn.body, /<a href="\/p\/zn-menus\/cookies"[^>]*>Read more<\/a>/, 'the cookie banner\'s policy link')
  await ok(owner.patch('/api/website/tenant-site', { cookies_banner_enabled: false }))
})

test('the sitemap lists a page at its path', async () => {
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  // The live copy's pages carry their path, as the rows have it.
  await sql`
    UPDATE website_publishes wp
       SET snapshot = jsonb_set(wp.snapshot, '{tenant_pages}', (
             SELECT jsonb_agg(p || jsonb_build_object('path', w.path, 'parent_id', w.parent_id) ORDER BY i)
               FROM jsonb_array_elements(wp.snapshot->'tenant_pages') WITH ORDINALITY AS x(p, i)
               JOIN website_pages w ON w.id = (p->>'id')::uuid))
      FROM tenant_site ts
     WHERE ts.tenant_id = ${ids.a} AND wp.id = ts.live_publish_id`
  const map = await page('/sitemap.xml', { host: LIVE })
  assert.equal(map.status, 200)
  assert.match(map.body, /\/p\/zn-menus\/zn-lunch\/zn-kids<\/loc>/)
  assert.match(map.body, /\/p\/zn-menus\/zn-lunch<\/loc>/)
  assert.doesNotMatch(map.body, /\/p\/zn-lunch<\/loc>/)
  const live = await page('/p/zn-menus/zn-lunch', { host: LIVE })
  assert.equal(live.status, 200)
  assert.match(live.body, /Zn lunch words/)
})

test('the table refuses a level deeper than MAX_PAGE_DEPTH written by hand', async () => {
  assert.equal(MAX_PAGE_DEPTH, 3, 'migration 378\'s trigger writes the depth as 3')
  const [k] = await sql`SELECT tenant_id, venue_id, path FROM website_pages WHERE id = ${kids.id}`
  assert.equal(k.path.split('/').length, MAX_PAGE_DEPTH)
  await assert.rejects(
    sql`INSERT INTO website_pages (tenant_id, venue_id, parent_id, slug, title, kind) VALUES (${k.tenant_id}, NULL, ${kids.id}, 'zn-fourth', 'Fourth', 'page')`,
    err => err.code === '23514' && /^website_pages_tree: pages go 3 levels deep at most/.test(err.message))
})
